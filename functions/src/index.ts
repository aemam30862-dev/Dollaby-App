import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as crypto from 'crypto';

admin.initializeApp();
const db = admin.firestore();

const ALLOWED_ROLES = new Set([
  'customer',
  'delivery_rep',
  'customer_service',
  'operations_employee',
  'ironing_employee',
  'quality_control',
  'flyer_manager',
  'delivery_manager',
  'accountant',
  'operations_manager',
  'super_admin',
]);

async function getCallerRole(uid: string): Promise<string> {
  const snap = await db.collection('users').doc(uid).get();
  if (!snap.exists || snap.data()?.status !== 'active') {
    throw new HttpsError('permission-denied', 'Account is missing or suspended.');
  }
  return String(snap.data()?.role || 'customer');
}

function hashOtp(orderId: string, otp: string): string {
  return crypto.createHash('sha256').update(`${orderId}:${otp}`).digest('hex');
}

// 1. Privileged Role Escalation / Assignment (Super Admin only)
export const setUserRole = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const callerRole = await getCallerRole(request.auth.uid);
  if (callerRole !== 'super_admin') {
    throw new HttpsError('permission-denied', 'Only super_admin may assign roles.');
  }
  const { targetUid, role } = request.data as { targetUid: string; role: string };
  if (!ALLOWED_ROLES.has(role)) {
    throw new HttpsError('invalid-argument', 'Invalid role specified.');
  }

  await admin.auth().setCustomUserClaims(targetUid, { role });
  await db.collection('users').doc(targetUid).update({
    role,
    updatedAt: new Date().toISOString(),
  });
  await db.collection('auditLogs').add({
    userId: request.auth.uid,
    userRole: callerRole,
    action: 'staff.role_changed_server',
    entityType: 'users',
    entityId: targetUid,
    newValue: role,
    createdAt: new Date().toISOString(),
  });
  return { ok: true };
});

// 2. Atomic Order Creation + Flyer Reservation
export const createOrderAtomic = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const uid = request.auth.uid;
  const userSnap = await db.collection('users').doc(uid).get();
  if (!userSnap.exists || userSnap.data()?.status !== 'active') {
    throw new HttpsError('permission-denied', 'Account inactive.');
  }

  const { items, serviceType, address, flyerCode, customerNotes, idempotencyKey } = request.data;
  const code = String(flyerCode || '').trim().toUpperCase().replace(/\s+/g, '');
  const totalQty = (items || []).reduce((s: number, i: { quantity: number }) => s + Number(i.quantity || 0), 0);

  if (totalQty < 3) {
    throw new HttpsError('invalid-argument', 'Minimum order is 3 pieces.');
  }
  if (!code) {
    throw new HttpsError('invalid-argument', 'Flyer code is required.');
  }

  // Idempotency guard
  const dup = await db
    .collection('orders')
    .where('customerId', '==', uid)
    .where('idempotencyKey', '==', idempotencyKey)
    .limit(1)
    .get();
  if (!dup.empty) {
    return { order: { id: dup.docs[0].id, ...dup.docs[0].data() } };
  }

  const orderRef = db.collection('orders').doc();
  const flyerRef = db.collection('flyers').doc(code);
  const now = new Date().toISOString();
  const orderNumber = `DLB-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const orderPayload = {
    orderNumber,
    idempotencyKey,
    customerId: uid,
    customerName: userSnap.data()?.fullName || '',
    customerPhone: address?.phone || userSnap.data()?.phone || '',
    addressSnapshot: address,
    flyerId: code,
    flyerCode: code,
    serviceType: serviceType === 'express' ? 'express' : 'regular',
    expectedItems: items,
    actualItems: [],
    expectedQuantity: totalQty,
    actualQuantity: 0,
    proposedPrice: null,
    approvedPrice: null,
    paymentCollectedAmount: 0,
    paymentStatus: 'unpaid',
    customerNotes: String(customerNotes || '').slice(0, 500),
    status: 'awaiting_pickup',
    createdAt: now,
    updatedAt: now,
  };

  await db.runTransaction(async (tx) => {
    const fSnap = await tx.get(flyerRef);
    if (!fSnap.exists) throw new HttpsError('not-found', 'Flyer not found.');
    const flyer = fSnap.data()!;
    if (flyer.status !== 'available') {
      throw new HttpsError('failed-precondition', 'Flyer is already used or reserved.');
    }

    tx.update(flyerRef, {
      status: 'reserved',
      orderId: orderRef.id,
      orderNumber,
      reservedAt: now,
      updatedAt: now,
    });

    const batchRef = db.collection('flyerBatches').doc(flyer.batchId);
    tx.update(batchRef, {
      availableCount: admin.firestore.FieldValue.increment(-1),
      reservedCount: admin.firestore.FieldValue.increment(1),
    });

    tx.set(orderRef, orderPayload);
  });

  return { order: { id: orderRef.id, ...orderPayload } };
});

// 3. Authorized Final Price Approval
export const approveOrderPrice = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const callerRole = await getCallerRole(request.auth.uid);
  if (!['operations_manager', 'super_admin'].includes(callerRole)) {
    throw new HttpsError('permission-denied', 'Unauthorized price approval.');
  }
  const { orderId, priceBreakdown, isAdjustment, reason } = request.data;
  const now = new Date().toISOString();
  const approved = {
    ...priceBreakdown,
    approvedAt: now,
    approvedBy: request.auth.uid,
  };
  await db.collection('orders').doc(orderId).update({
    approvedPrice: approved,
    status: 'price_approved',
    updatedAt: now,
  });
  await db.collection('auditLogs').add({
    userId: request.auth.uid,
    userRole: callerRole,
    action: isAdjustment ? 'order.price_adjusted' : 'order.price_approved',
    entityType: 'orders',
    entityId: orderId,
    newValue: String(approved.finalTotal),
    reason: String(reason || ''),
    createdAt: now,
  });
  return { ok: true };
});

// 4. Atomic Wallet Ledger Entry
export const recordWalletLedgerEntry = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const callerRole = await getCallerRole(request.auth.uid);
  if (!['accountant', 'super_admin'].includes(callerRole)) {
    throw new HttpsError('permission-denied', 'Finance permission required.');
  }
  const { customerId, type, amount, description, reason, referenceKey } = request.data;
  const cleanAmount = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new HttpsError('invalid-argument', 'Amount must be positive.');
  }
  const isCredit = type === 'credit' || type === 'refund';
  const walletRef = db.collection('walletAccounts').doc(customerId);
  const txRef = db.collection('walletTransactions').doc();
  const now = new Date().toISOString();

  let resultTx: Record<string, unknown> = {};
  await db.runTransaction(async (tx) => {
    const wSnap = await tx.get(walletRef);
    const balBefore = Number(wSnap.data()?.balance || 0);
    const balAfter = Math.round((balBefore + (isCredit ? cleanAmount : -cleanAmount)) * 100) / 100;
    if (balAfter < 0) {
      throw new HttpsError('failed-precondition', 'Insufficient wallet balance.');
    }
    tx.set(
      walletRef,
      {
        balance: balAfter,
        totalCredits: admin.firestore.FieldValue.increment(isCredit ? cleanAmount : 0),
        totalDebits: admin.firestore.FieldValue.increment(!isCredit ? cleanAmount : 0),
        updatedAt: now,
      },
      { merge: true }
    );
    resultTx = {
      id: txRef.id,
      customerId,
      type,
      amount: cleanAmount,
      balanceBefore: balBefore,
      balanceAfter: balAfter,
      description,
      reason,
      referenceKey: referenceKey || null,
      createdBy: request.auth!.uid,
      createdAt: now,
    };
    tx.set(txRef, resultTx);
  });
  return { transaction: resultTx };
});

// 5. Generate Secure Delivery OTP (Never exposed to courier!)
export const generateDeliveryOtp = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const callerRole = await getCallerRole(request.auth.uid);
  if (!['delivery_manager', 'operations_manager', 'super_admin'].includes(callerRole)) {
    throw new HttpsError('permission-denied', 'Unauthorized to issue delivery OTP.');
  }
  const { orderId } = request.data as { orderId: string };
  const orderSnap = await db.collection('orders').doc(orderId).get();
  if (!orderSnap.exists) throw new HttpsError('not-found', 'Order not found.');
  const order = orderSnap.data()!;

  const settingsSnap = await db.collection('systemSettings').doc('global').get();
  const validityMinutes = Number(settingsSnap.data()?.otpValidityMinutes || 30);

  const otpPlain = String(100000 + crypto.randomInt(0, 900000));
  const expiresAt = new Date(Date.now() + validityMinutes * 60 * 1000).toISOString();

  await db.collection('orders').doc(orderId).update({
    deliveryOtpHash: hashOtp(orderId, otpPlain),
    deliveryOtpExpiresAt: expiresAt,
    deliveryOtpAttempts: 0,
    deliveryOtpConsumed: false,
    updatedAt: new Date().toISOString(),
  });
  await db.collection('orderDeliveryOtps').doc(orderId).set({
    orderId,
    customerId: order.customerId,
    code: otpPlain,
    expiresAt,
    consumed: false,
    createdAt: new Date().toISOString(),
  });
  return { expiresAt };
});

// 6. Verify Delivery OTP & Atomically Consume Flyer
export const verifyDeliveryOtp = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { orderId, otp } = request.data as { orderId: string; otp: string };
  const candidate = hashOtp(orderId, String(otp || '').trim());
  const now = new Date().toISOString();

  const settingsSnap = await db.collection('systemSettings').doc('global').get();
  const maxAttempts = Number(settingsSnap.data()?.otpMaxAttempts || 5);

  await db.runTransaction(async (tx) => {
    const orderRef = db.collection('orders').doc(orderId);
    const oSnap = await tx.get(orderRef);
    if (!oSnap.exists) throw new HttpsError('not-found', 'Order not found.');
    const order = oSnap.data()!;

    if (order.deliveryOtpConsumed) {
      throw new HttpsError('failed-precondition', 'OTP already consumed.');
    }
    if (new Date(order.deliveryOtpExpiresAt).getTime() < Date.now()) {
      throw new HttpsError('deadline-exceeded', 'OTP expired.');
    }
    if ((order.deliveryOtpAttempts || 0) >= maxAttempts) {
      throw new HttpsError('resource-exhausted', 'OTP retry limit exceeded.');
    }
    if (candidate !== order.deliveryOtpHash) {
      tx.update(orderRef, {
        deliveryOtpAttempts: admin.firestore.FieldValue.increment(1),
        updatedAt: now,
      });
      throw new HttpsError('invalid-argument', 'Invalid OTP code.');
    }

    tx.update(orderRef, {
      status: 'delivered',
      deliveryOtpConsumed: true,
      deliveredAt: now,
      updatedAt: now,
    });

    const flyerRef = db.collection('flyers').doc(order.flyerId);
    const fSnap = await tx.get(flyerRef);
    if (fSnap.exists) {
      tx.update(flyerRef, { status: 'consumed', consumedAt: now, updatedAt: now });
      tx.update(db.collection('flyerBatches').doc(fSnap.data()!.batchId), {
        reservedCount: admin.firestore.FieldValue.increment(-1),
        consumedCount: admin.firestore.FieldValue.increment(1),
      });
    }
    tx.update(db.collection('orderDeliveryOtps').doc(orderId), { consumed: true });
  });

  return { ok: true };
});
