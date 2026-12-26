export type PromoFormat = 'vertical' | 'horizontal';

export type PromoSceneKey =
  | 'intro'
  | 'wallet'
  | 'order_qr'
  | 'notifications_courier'
  | 'operations_otp'
  | 'cta';

export interface PromoScene {
  key: PromoSceneKey;
  badge: string;
  headline: string;
  subline: string;
  voiceScript: string;
  durationSec: number; // Updated automatically once voiceover audio is generated
  audioBase64?: string;
  audioMime?: string;
}

export interface PromoBrandOptions {
  companyNameAr: string;
  companyNameEn: string;
  cityLabel: string;
  phoneLabel: string;
  tokenRateLabel: string;
  vodafoneLabel: string;
  instapayLabel: string;
}

export function buildDefaultPromoScenes(cityLabel = 'بنها'): PromoScene[] {
  return [
    {
      key: 'intro',
      badge: 'دولابي | DOLABY',
      headline: 'ملابسك مكوية ومرتبة… من الباب للباب!',
      subline: `أذكى خدمة كي ملابس في ${cityLabel} — سرعة، أمان، ومتابعة لحظية.`,
      voiceScript: `زهقت من زحمة المكوجي وتضييع الوقت؟ مع تطبيق دولابي، هدومك هتتكوي وتوصلك لحد باب بيتك في ${cityLabel}، في معادك وبأعلى جودة.`,
      durationSec: 7.5,
    },
    {
      key: 'wallet',
      badge: 'محفظة التوكنز',
      headline: 'اشحن بالتوكنز بسهولة… فودافون كاش وإنستا باي',
      subline: 'اختر الباقة المناسبة، حوّل في ثوانٍ، وتابع رصيدك بكل شفافية.',
      voiceScript:
        'فكرتنا بسيطة جداً: بتشحن محفظتك بالتوكنز من خلال فودافون كاش أو إنستا باي، وتختار الباقة اللي تناسبك، ورصيدك كله واضح قدامك جوه التطبيق.',
      durationSec: 8,
    },
    {
      key: 'order_qr',
      badge: 'طلب جديد + QR',
      headline: 'حدد ملابسك وامسح كود الفلاير في لحظة',
      subline: 'اختر منطقتك، امسح رمز QR، ويتم الخصم الفوري من رصيدك.',
      voiceScript:
        'لما تحتاج تكوي، بتحدد القطع جوه التطبيق، وتختار منطقتك، وتعمل إسكان لكود الفلاير الخاص بيك. التوكنز بتتخصم فوراً وبيتحجز طلبك بأمان.',
      durationSec: 8,
    },
    {
      key: 'notifications_courier',
      badge: 'توجيه ذكي وإشعارات فورية',
      headline: 'إشعار لحظي للمندوب والإدارة حتى والموبايل مقفول',
      subline: 'مندوب منطقتك يستلم بياناتك ويتواصل معك فوراً عبر واتساب.',
      voiceScript:
        'في نفس اللحظة، بيوصل إشعار فوري للإدارة ولمندوبين منطقتك حتى لو موبايلاتهم مقفولة. المندوب يقبل الطلب ويكلمك واتساب ويجيلك لحد الباب.',
      durationSec: 8,
    },
    {
      key: 'operations_otp',
      badge: 'جودة مضمونة ورمز OTP',
      headline: 'فحص فعلي، كي احترافي، وتسليم برمز أمان',
      subline: 'تابع كل مرحلة: استلام ← فحص ← كي ← جودة ← تغليف وتسليم.',
      voiceScript:
        'بعد الفحص والكي ومراقبة الجودة والتغليف، هدومك بتوصلك تاني مكوية ومظبوطة، وما بتتسلمش غير برمز أمان خاص بيك علشان تضمن حقك كامل.',
      durationSec: 8.5,
    },
    {
      key: 'cta',
      badge: 'ابدأ الآن',
      headline: 'دولابي… راحتك تبدأ من أول فلاير!',
      subline: `سجّل حسابك مجاناً اليوم واطلب خدمتك في ${cityLabel}.`,
      voiceScript:
        'دولابي… هدومك جاهزة، ووقتك ملكك. سجّل حسابك دلوقتي، اطلب أول فلاير، وسيب المكوى علينا!',
      durationSec: 6.5,
    },
  ];
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        let clipped = rest;
        while (clipped.length > 3 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(clipped === rest ? rest : `${clipped.trim()}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

function drawBrandMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  inverted = true
) {
  ctx.save();
  const half = size / 2;
  const grad = ctx.createLinearGradient(cx - half, cy - half, cx + half, cy + half);
  grad.addColorStop(0, '#0D9488');
  grad.addColorStop(1, '#14B8A6');
  ctx.fillStyle = inverted ? grad : '#0F2540';
  roundRectPath(ctx, cx - half, cy - half, size, size, size * 0.24);
  ctx.fill();

  // Minimal geometric hanger + crisp fold line
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(3, size * 0.065);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Hook
  ctx.beginPath();
  ctx.arc(cx, cy - size * 0.16, size * 0.08, Math.PI, 0, false);
  ctx.quadraticCurveTo(cx + size * 0.08, cy - size * 0.06, cx, cy - size * 0.05);
  ctx.stroke();

  // Shoulders
  ctx.beginPath();
  ctx.moveTo(cx, cy - size * 0.05);
  ctx.lineTo(cx - size * 0.27, cy + size * 0.16);
  ctx.lineTo(cx + size * 0.27, cy + size * 0.16);
  ctx.closePath();
  ctx.stroke();

  ctx.restore();
}

function drawPhoneFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  renderScreen: (sx: number, sy: number, sw: number, sh: number) => void
) {
  ctx.save();
  // Soft shadow
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = w * 0.14;
  ctx.shadowOffsetY = w * 0.05;

  // Outer bezel
  const bezelGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  bezelGrad.addColorStop(0, '#334155');
  bezelGrad.addColorStop(0.5, '#0F172A');
  bezelGrad.addColorStop(1, '#1E293B');
  ctx.fillStyle = bezelGrad;
  roundRectPath(ctx, x, y, w, h, w * 0.11);
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.lineWidth = Math.max(2, w * 0.008);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  roundRectPath(ctx, x, y, w, h, w * 0.11);
  ctx.stroke();

  // Screen clip
  const pad = w * 0.036;
  const sx = x + pad;
  const sy = y + pad;
  const sw = w - pad * 2;
  const sh = h - pad * 2;
  const sr = w * 0.082;

  ctx.save();
  roundRectPath(ctx, sx, sy, sw, sh, sr);
  ctx.clip();

  // App background
  ctx.fillStyle = '#F4F6F9';
  ctx.fillRect(sx, sy, sw, sh);

  renderScreen(sx, sy, sw, sh);
  ctx.restore();

  // Dynamic notch
  const nw = sw * 0.32;
  const nh = Math.max(16, sh * 0.028);
  ctx.fillStyle = '#0F172A';
  roundRectPath(ctx, sx + (sw - nw) / 2, sy + nh * 0.42, nw, nh, nh / 2);
  ctx.fill();

  ctx.restore();
}

function drawAppHeader(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  title: string
) {
  const hh = sh * 0.115;
  ctx.fillStyle = '#0F2540';
  ctx.fillRect(sx, sy, sw, hh);

  ctx.textAlign = 'right';
  ctx.direction = 'rtl';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(sw * 0.056)}px Cairo, sans-serif`;
  ctx.fillText(title, sx + sw * 0.92, sy + hh * 0.78);

  ctx.fillStyle = '#2DD4BF';
  ctx.textAlign = 'left';
  ctx.font = `700 ${Math.round(sw * 0.04)}px Cairo, sans-serif`;
  ctx.fillText('DOLABY', sx + sw * 0.08, sy + hh * 0.76);
  return sy + hh;
}

function drawScenePhoneContent(
  ctx: CanvasRenderingContext2D,
  key: PromoSceneKey,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  p: number,
  brand: PromoBrandOptions
) {
  ctx.direction = 'rtl';

  if (key === 'intro') {
    const topGrad = ctx.createLinearGradient(sx, sy, sx, sy + sh);
    topGrad.addColorStop(0, '#0F2540');
    topGrad.addColorStop(0.65, '#133154');
    topGrad.addColorStop(1, '#0D9488');
    ctx.fillStyle = topGrad;
    ctx.fillRect(sx, sy, sw, sh);

    drawBrandMark(ctx, sx + sw / 2, sy + sh * 0.34, sw * 0.34, true);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(sw * 0.12)}px Cairo, sans-serif`;
    ctx.fillText(brand.companyNameAr || 'دولابي', sx + sw / 2, sy + sh * 0.54);

    ctx.fillStyle = '#99F6E4';
    ctx.font = `600 ${Math.round(sw * 0.05)}px Cairo, sans-serif`;
    ctx.fillText('خدمة كي الملابس من الباب للباب', sx + sw / 2, sy + sh * 0.61);

    // Feature pills
    const pills = ['محفظة توكنز', 'مسح QR ذكي', 'إشعارات فورية'];
    pills.forEach((txt, i) => {
      const py = sy + sh * (0.69 + i * 0.085);
      const slide = (1 - easeOutCubic(p * 2.1 - i * 0.2)) * sw * 0.18;
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      roundRectPath(ctx, sx + sw * 0.14 + slide, py, sw * 0.72, sh * 0.062, 16);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${Math.round(sw * 0.048)}px Cairo, sans-serif`;
      ctx.fillText(txt, sx + sw / 2 + slide, py + sh * 0.042);
    });
    return;
  }

  if (key === 'wallet') {
    const bodyTop = drawAppHeader(ctx, sx, sy, sw, sh, 'محفظتي');
    const pad = sw * 0.07;

    // Balance card
    const cardGrad = ctx.createLinearGradient(sx + pad, bodyTop + pad, sx + sw - pad, bodyTop + sh * 0.25);
    cardGrad.addColorStop(0, '#0F2540');
    cardGrad.addColorStop(1, '#0D9488');
    ctx.fillStyle = cardGrad;
    roundRectPath(ctx, sx + pad, bodyTop + pad * 0.8, sw - pad * 2, sh * 0.2, 18);
    ctx.fill();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#CCFBF1';
    ctx.font = `600 ${Math.round(sw * 0.042)}px Cairo, sans-serif`;
    ctx.fillText('رصيدك المتاح (توكنز)', sx + sw - pad * 1.5, bodyTop + pad * 1.7);

    const animatedBal = Math.round(easeOutCubic(Math.min(1, p * 1.6)) * 45);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(sw * 0.11)}px Cairo, sans-serif`;
    ctx.fillText(`${animatedBal} توكن`, sx + sw - pad * 1.5, bodyTop + pad * 3.1);

    // Packages title
    const pkgY = bodyTop + sh * 0.28;
    ctx.fillStyle = '#0F2540';
    ctx.font = `700 ${Math.round(sw * 0.048)}px Cairo, sans-serif`;
    ctx.fillText('اختر باقة الشحن', sx + sw - pad, pkgY);

    const pkgs = [
      { egp: '100 ج.م', tag: 'بداية سريعة', active: false },
      { egp: '200 ج.م', tag: 'الأكثر طلباً', active: true },
      { egp: '500 ج.م', tag: 'للعائلات', active: false },
    ];
    pkgs.forEach((pk, idx) => {
      const cy = pkgY + sh * 0.045 + idx * sh * 0.115;
      const appear = easeOutCubic(p * 2.2 - idx * 0.22);
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, appear);
      ctx.fillStyle = pk.active ? '#F0FDFA' : '#FFFFFF';
      roundRectPath(ctx, sx + pad, cy, sw - pad * 2, sh * 0.095, 14);
      ctx.fill();
      ctx.strokeStyle = pk.active ? '#0D9488' : '#E2E8F0';
      ctx.lineWidth = pk.active ? 3 : 1.5;
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.fillStyle = '#0F2540';
      ctx.font = `800 ${Math.round(sw * 0.056)}px Cairo, sans-serif`;
      ctx.fillText(pk.egp, sx + sw - pad * 1.5, cy + sh * 0.045);

      ctx.fillStyle = '#0D9488';
      ctx.font = `600 ${Math.round(sw * 0.038)}px Cairo, sans-serif`;
      ctx.fillText(pk.tag, sx + sw - pad * 1.5, cy + sh * 0.078);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F766E';
      ctx.font = `700 ${Math.round(sw * 0.042)}px Cairo, sans-serif`;
      ctx.fillText('← توكنز فورية', sx + pad * 1.5, cy + sh * 0.056);
      ctx.restore();
    });

    // Payment method badges
    const mY = bodyTop + sh * 0.7;
    const btnW = (sw - pad * 2.6) / 2;
    ctx.fillStyle = '#DC2626';
    roundRectPath(ctx, sx + sw - pad - btnW, mY, btnW, sh * 0.08, 12);
    ctx.fill();
    ctx.fillStyle = '#6D28D9';
    roundRectPath(ctx, sx + pad, mY, btnW, sh * 0.08, 12);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(sw * 0.043)}px Cairo, sans-serif`;
    ctx.fillText('فودافون كاش', sx + sw - pad - btnW / 2, mY + sh * 0.05);
    ctx.fillText('إنستا باي', sx + pad + btnW / 2, mY + sh * 0.05);
    return;
  }

  if (key === 'order_qr') {
    const bodyTop = drawAppHeader(ctx, sx, sy, sw, sh, 'طلب جديد');
    const pad = sw * 0.07;

    // Area selector pill
    ctx.fillStyle = '#FFFFFF';
    roundRectPath(ctx, sx + pad, bodyTop + pad * 0.7, sw - pad * 2, sh * 0.075, 12);
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F2540';
    ctx.font = `700 ${Math.round(sw * 0.044)}px Cairo, sans-serif`;
    ctx.fillText(`المنطقة: ${brand.cityLabel || 'بنها'}`, sx + sw - pad * 1.4, bodyTop + pad * 0.7 + sh * 0.048);

    // Items list
    const items = [
      { label: 'قميص رجالي', qty: '4 قطع' },
      { label: 'بنطلون كلاسيك', qty: '2 قطعة' },
      { label: 'عباية / فستان', qty: '1 قطعة' },
    ];
    items.forEach((it, i) => {
      const iy = bodyTop + sh * 0.14 + i * sh * 0.085;
      ctx.fillStyle = '#FFFFFF';
      roundRectPath(ctx, sx + pad, iy, sw - pad * 2, sh * 0.068, 12);
      ctx.fill();
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0F2540';
      ctx.font = `700 ${Math.round(sw * 0.043)}px Cairo, sans-serif`;
      ctx.fillText(it.label, sx + sw - pad * 1.4, iy + sh * 0.045);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0D9488';
      ctx.font = `700 ${Math.round(sw * 0.041)}px Cairo, sans-serif`;
      ctx.fillText(it.qty, sx + pad * 1.4, iy + sh * 0.045);
    });

    // QR Scanner Box
    const qSize = sw * 0.52;
    const qx = sx + (sw - qSize) / 2;
    const qy = bodyTop + sh * 0.43;
    ctx.fillStyle = '#0F2540';
    roundRectPath(ctx, qx, qy, qSize, qSize, 18);
    ctx.fill();

    // Stylized QR matrix inside
    const inner = qSize * 0.7;
    const ix = qx + (qSize - inner) / 2;
    const iy = qy + (qSize - inner) / 2;
    ctx.fillStyle = '#FFFFFF';
    roundRectPath(ctx, ix - 8, iy - 8, inner + 16, inner + 16, 10);
    ctx.fill();

    ctx.fillStyle = '#0F2540';
    const cells = 7;
    const cs = inner / cells;
    for (let r = 0; r < cells; r += 1) {
      for (let c = 0; c < cells; c += 1) {
        const isCorner =
          (r < 2 && c < 2) || (r < 2 && c >= cells - 2) || (r >= cells - 2 && c < 2);
        const on = isCorner || (r * 7 + c * 3 + r * c) % 2 === 0;
        if (on) {
          ctx.fillRect(ix + c * cs + 1, iy + r * cs + 1, cs - 2, cs - 2);
        }
      }
    }

    // Animated laser scan line
    const scanY = iy + ((Math.sin(p * Math.PI * 3.5) + 1) / 2) * inner;
    ctx.strokeStyle = '#14B8A6';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(ix - 10, scanY);
    ctx.lineTo(ix + inner + 10, scanY);
    ctx.stroke();

    // Submit confirmation button
    const btnY = bodyTop + sh * 0.74;
    ctx.fillStyle = '#0D9488';
    roundRectPath(ctx, sx + pad, btnY, sw - pad * 2, sh * 0.082, 14);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(sw * 0.048)}px Cairo, sans-serif`;
    ctx.fillText('إرسال الطلب وخصم التوكنز ✓', sx + sw / 2, btnY + sh * 0.052);
    return;
  }

  if (key === 'notifications_courier') {
    const bodyTop = drawAppHeader(ctx, sx, sy, sw, sh, 'مهام المندوب');
    const pad = sw * 0.07;

    // Animated lock-screen push banner sliding down from top
    const popProgress = easeOutCubic(Math.min(1, p * 2.4));
    const popY = sy + sh * 0.05 + (popProgress - 1) * sh * 0.16;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#0F2540';
    roundRectPath(ctx, sx + pad * 0.65, popY, sw - pad * 1.3, sh * 0.13, 18);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#14B8A6';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#2DD4BF';
    ctx.font = `700 ${Math.round(sw * 0.036)}px Cairo, sans-serif`;
    ctx.fillText('إشعار فوري • حتى والموبايل مقفول', sx + sw - pad * 1.2, popY + sh * 0.042);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(sw * 0.046)}px Cairo, sans-serif`;
    ctx.fillText(`طلب جديد في ${brand.cityLabel || 'بنها'}!`, sx + sw - pad * 1.2, popY + sh * 0.088);
    ctx.restore();

    // Courier order card
    const cardY = bodyTop + sh * 0.12;
    ctx.fillStyle = '#FFFFFF';
    roundRectPath(ctx, sx + pad, cardY, sw - pad * 2, sh * 0.56, 18);
    ctx.fill();
    ctx.strokeStyle = '#0D9488';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F2540';
    ctx.font = `800 ${Math.round(sw * 0.054)}px Cairo, sans-serif`;
    ctx.fillText('تفاصيل العميل والطلب', sx + sw - pad * 1.5, cardY + sh * 0.07);

    const rows = [
      'المنطقة: داخل نطاق التغطية',
      'كود الفلاير: محجوز ومؤكد ✓',
      'عدد القطع: جاهز للاستلام',
      'التواصل المباشر: هاتف / واتساب',
    ];
    rows.forEach((line, idx) => {
      const ry = cardY + sh * (0.145 + idx * 0.075);
      ctx.fillStyle = '#F4F6F9';
      roundRectPath(ctx, sx + pad * 1.4, ry - sh * 0.038, sw - pad * 2.8, sh * 0.056, 10);
      ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.font = `600 ${Math.round(sw * 0.04)}px Cairo, sans-serif`;
      ctx.fillText(line, sx + sw - pad * 1.7, ry);
    });

    // Claim & WhatsApp buttons
    const bY = cardY + sh * 0.455;
    ctx.fillStyle = '#0D9488';
    roundRectPath(ctx, sx + pad * 1.4, bY, sw - pad * 2.8, sh * 0.075, 12);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(sw * 0.046)}px Cairo, sans-serif`;
    ctx.fillText('قبول الطلب الآن ✓', sx + sw / 2, bY + sh * 0.048);

    // Subtle green WhatsApp chip
    const wY = bodyTop + sh * 0.72;
    ctx.fillStyle = '#16A34A';
    roundRectPath(ctx, sx + pad, wY, sw - pad * 2, sh * 0.075, 14);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(sw * 0.046)}px Cairo, sans-serif`;
    ctx.fillText('محادثة واتساب مباشرة مع العميل', sx + sw / 2, wY + sh * 0.048);
    return;
  }

  if (key === 'operations_otp') {
    const bodyTop = drawAppHeader(ctx, sx, sy, sw, sh, 'متابعة التشغيل');
    const pad = sw * 0.07;

    const stages = [
      'تم الاستلام من العميل',
      'الفحص الفعلي وتسعير القطع',
      'الكي الاحترافي بالبخار',
      'مراقبة الجودة والتغليف',
      'جاهز للتسليم للعميل',
    ];
    const activeIdx = Math.min(stages.length - 1, Math.floor(p * stages.length * 1.15));

    stages.forEach((st, i) => {
      const cy = bodyTop + sh * (0.04 + i * 0.098);
      const done = i <= activeIdx;
      ctx.fillStyle = done ? '#F0FDFA' : '#FFFFFF';
      roundRectPath(ctx, sx + pad, cy, sw - pad * 2, sh * 0.078, 12);
      ctx.fill();
      ctx.strokeStyle = done ? '#0D9488' : '#E2E8F0';
      ctx.lineWidth = done ? 2 : 1.5;
      ctx.stroke();

      // Circle dot
      const dx = sx + sw - pad * 1.75;
      const dy = cy + sh * 0.039;
      ctx.fillStyle = done ? '#0D9488' : '#CBD5E1';
      ctx.beginPath();
      ctx.arc(dx, dy, sw * 0.032, 0, Math.PI * 2);
      ctx.fill();
      if (done) {
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.font = `800 ${Math.round(sw * 0.038)}px Cairo, sans-serif`;
        ctx.fillText('✓', dx, dy + sw * 0.013);
      }

      ctx.textAlign = 'right';
      ctx.fillStyle = done ? '#0F2540' : '#94A3B8';
      ctx.font = `700 ${Math.round(sw * 0.041)}px Cairo, sans-serif`;
      ctx.fillText(st, dx - sw * 0.055, dy + sw * 0.013);
    });

    // OTP Card
    const otpY = bodyTop + sh * 0.57;
    ctx.fillStyle = '#0F2540';
    roundRectPath(ctx, sx + pad, otpY, sw - pad * 2, sh * 0.22, 18);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#5EEAD4';
    ctx.font = `700 ${Math.round(sw * 0.042)}px Cairo, sans-serif`;
    ctx.fillText('رمز استلام الأمان (OTP)', sx + sw / 2, otpY + sh * 0.062);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(sw * 0.11)}px monospace`;
    ctx.fillText('• • • • • •', sx + sw / 2, otpY + sh * 0.145);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `600 ${Math.round(sw * 0.036)}px Cairo, sans-serif`;
    ctx.fillText('لا يُسلّم الطلب إلا بعد تأكيد الرمز', sx + sw / 2, otpY + sh * 0.19);
    return;
  }

  // CTA scene
  const grad = ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
  grad.addColorStop(0, '#0F2540');
  grad.addColorStop(1, '#0D9488');
  ctx.fillStyle = grad;
  ctx.fillRect(sx, sy, sw, sh);

  drawBrandMark(ctx, sx + sw / 2, sy + sh * 0.36, sw * 0.38, true);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${Math.round(sw * 0.105)}px Cairo, sans-serif`;
  ctx.fillText(brand.companyNameAr || 'دولابي', sx + sw / 2, sy + sh * 0.56);

  ctx.fillStyle = '#CCFBF1';
  ctx.font = `700 ${Math.round(sw * 0.052)}px Cairo, sans-serif`;
  ctx.fillText('جرّب أول طلب النهاردة', sx + sw / 2, sy + sh * 0.64);

  const btnY = sy + sh * 0.72;
  ctx.fillStyle = '#FFFFFF';
  roundRectPath(ctx, sx + sw * 0.12, btnY, sw * 0.76, sh * 0.09, 18);
  ctx.fill();
  ctx.fillStyle = '#0F2540';
  ctx.font = `800 ${Math.round(sw * 0.054)}px Cairo, sans-serif`;
  ctx.fillText('سجّل الآن مجاناً', sx + sw / 2, btnY + sh * 0.058);

  if (brand.phoneLabel) {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(sw * 0.05)}px monospace`;
    ctx.fillText(brand.phoneLabel, sx + sw / 2, sy + sh * 0.88);
  }
}

export function renderPromoFrame(
  ctx: CanvasRenderingContext2D,
  scene: PromoScene,
  sceneIndex: number,
  totalScenes: number,
  localTimeSec: number,
  overallProgress: number,
  format: PromoFormat,
  brand: PromoBrandOptions
) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const dur = Math.max(2, scene.durationSec);
  const p = Math.max(0, Math.min(1, localTimeSec / dur));

  // Transition fade in / fade out
  const fadeIn = Math.min(1, localTimeSec / 0.45);
  const fadeOut = Math.min(1, (dur - localTimeSec) / 0.35);
  const alpha = Math.max(0, Math.min(fadeIn, fadeOut));

  // Deep Navy background with animated radial Teal glow
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#09182B');
  bg.addColorStop(0.55, '#0F2540');
  bg.addColorStop(1, '#0B3547');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle moving ambient glows
  const glowX = W * (0.25 + 0.5 * Math.sin(overallProgress * Math.PI * 2 + sceneIndex));
  const glowY = H * (0.2 + 0.15 * Math.cos(overallProgress * Math.PI * 2));
  const rad1 = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, Math.max(W, H) * 0.55);
  rad1.addColorStop(0, 'rgba(13, 148, 136, 0.32)');
  rad1.addColorStop(1, 'rgba(13, 148, 136, 0)');
  ctx.fillStyle = rad1;
  ctx.fillRect(0, 0, W, H);

  // Subtle diagonal grid accents
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1.5;
  const step = Math.round(Math.min(W, H) * 0.08);
  for (let gx = 0; gx < W; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.direction = 'rtl';

  const floatY = Math.sin(p * Math.PI * 2) * (H * 0.008);
  const scaleIn = 0.96 + 0.04 * easeOutCubic(p * 3);

  if (format === 'vertical') {
    // 1080 x 1920 Layout
    // Top Brand Header
    drawBrandMark(ctx, W - 110, 108, 68, true);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 40px Cairo, sans-serif';
    ctx.fillText(brand.companyNameAr || 'دولابي', W - 165, 110);
    ctx.fillStyle = '#5EEAD4';
    ctx.font = '700 22px Cairo, sans-serif';
    ctx.fillText(brand.companyNameEn || 'DOLABY', W - 165, 138);

    // Step indicator badge top-left
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRectPath(ctx, 64, 78, 150, 56, 28);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#CCFBF1';
    ctx.font = '700 26px Cairo, sans-serif';
    ctx.fillText(`${sceneIndex + 1} / ${totalScenes}`, 139, 116);

    // Scene Badge
    ctx.fillStyle = '#0D9488';
    roundRectPath(ctx, W / 2 - 190, 200, 380, 56, 28);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 28px Cairo, sans-serif';
    ctx.fillText(scene.badge, W / 2, 238);

    // Headline
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 62px Cairo, sans-serif';
    const headLines = wrapTextLines(ctx, scene.headline, W - 130, 2);
    headLines.forEach((line, i) => {
      ctx.fillText(line, W / 2, 336 + i * 78);
    });

    // Subline
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 32px Cairo, sans-serif';
    const subStart = 336 + headLines.length * 78 + 8;
    const subLines = wrapTextLines(ctx, scene.subline, W - 150, 2);
    subLines.forEach((line, i) => {
      ctx.fillText(line, W / 2, subStart + i * 44);
    });

    // Hero Phone Mockup
    const phoneW = 540 * scaleIn;
    const phoneH = 1040 * scaleIn;
    const phoneX = (W - phoneW) / 2;
    const phoneY = 580 + floatY;
    drawPhoneFrame(ctx, phoneX, phoneY, phoneW, phoneH, (sx, sy, sw, sh) => {
      drawScenePhoneContent(ctx, scene.key, sx, sy, sw, sh, p, brand);
    });

    // Subtitle box at bottom
    const capH = 180;
    const capY = H - capH - 72;
    ctx.fillStyle = 'rgba(9, 24, 43, 0.88)';
    roundRectPath(ctx, 56, capY, W - 112, capH, 26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 31px Cairo, sans-serif';
    const capLines = wrapTextLines(ctx, scene.voiceScript, W - 170, 3);
    const totalCapH = capLines.length * 46;
    const capStart = capY + (capH - totalCapH) / 2 + 33;
    capLines.forEach((line, i) => {
      ctx.fillText(line, W / 2, capStart + i * 46);
    });
  } else {
    // 1920 x 1080 Horizontal Layout (YouTube / Facebook / Presentation)
    drawBrandMark(ctx, W - 120, 96, 68, true);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 38px Cairo, sans-serif';
    ctx.fillText(brand.companyNameAr || 'دولابي', W - 176, 98);
    ctx.fillStyle = '#5EEAD4';
    ctx.font = '700 21px Cairo, sans-serif';
    ctx.fillText(brand.companyNameEn || 'DOLABY', W - 176, 126);

    // Step indicator top-left
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRectPath(ctx, 76, 68, 150, 54, 27);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#CCFBF1';
    ctx.font = '700 25px Cairo, sans-serif';
    ctx.fillText(`${sceneIndex + 1} / ${totalScenes}`, 151, 105);

    // Left column: Phone mockup
    const phoneW = 420 * scaleIn;
    const phoneH = 820 * scaleIn;
    const phoneX = 180;
    const phoneY = (H - phoneH) / 2 - 12 + floatY;
    drawPhoneFrame(ctx, phoneX, phoneY, phoneW, phoneH, (sx, sy, sw, sh) => {
      drawScenePhoneContent(ctx, scene.key, sx, sy, sw, sh, p, brand);
    });

    // Right column: Text content (RTL)
    const rightEdge = W - 120;
    const textMaxW = W - 820;

    // Badge
    ctx.fillStyle = '#0D9488';
    roundRectPath(ctx, rightEdge - 360, 240, 360, 58, 29);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 28px Cairo, sans-serif';
    ctx.fillText(scene.badge, rightEdge - 180, 278);

    // Headline
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 72px Cairo, sans-serif';
    const headLines = wrapTextLines(ctx, scene.headline, textMaxW, 3);
    headLines.forEach((line, i) => {
      ctx.fillText(line, rightEdge, 395 + i * 92);
    });

    // Subline
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 36px Cairo, sans-serif';
    const subY = 395 + headLines.length * 92 + 24;
    const subLines = wrapTextLines(ctx, scene.subline, textMaxW, 2);
    subLines.forEach((line, i) => {
      ctx.fillText(line, rightEdge, subY + i * 50);
    });

    // Subtitle pill on bottom-right
    const capH = 148;
    const capY = H - capH - 68;
    ctx.fillStyle = 'rgba(9, 24, 43, 0.88)';
    roundRectPath(ctx, rightEdge - textMaxW, capY, textMaxW, capH, 24);
    ctx.fill();
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 29px Cairo, sans-serif';
    const capLines = wrapTextLines(ctx, scene.voiceScript, textMaxW - 56, 3);
    const totalCapH = capLines.length * 42;
    const capStart = capY + (capH - totalCapH) / 2 + 30;
    capLines.forEach((line, i) => {
      ctx.fillText(line, rightEdge - 28, capStart + i * 42);
    });
  }

  ctx.restore();

  // Overall progress bar at very bottom
  const barH = format === 'vertical' ? 12 : 10;
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(0, H - barH, W, barH);
  const progGrad = ctx.createLinearGradient(W, 0, 0, 0);
  progGrad.addColorStop(0, '#0D9488');
  progGrad.addColorStop(1, '#2DD4BF');
  ctx.fillStyle = progGrad;
  const fillW = W * Math.max(0, Math.min(1, overallProgress));
  ctx.fillRect(W - fillW, H - barH, fillW, barH);
}
