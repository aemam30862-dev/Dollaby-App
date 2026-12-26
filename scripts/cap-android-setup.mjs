import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

if (!fs.existsSync(manifestPath)) {
  console.error('AndroidManifest.xml not found. Run `npx cap add android` first.');
  process.exit(1);
}

let xml = fs.readFileSync(manifestPath, 'utf8');

const permissions = [
  'android.permission.INTERNET',
  'android.permission.CAMERA',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.VIBRATE',
];

for (const perm of permissions) {
  if (!xml.includes(perm)) {
    xml = xml.replace(
      '</manifest>',
      `    <uses-permission android:name="${perm}" />\n</manifest>`
    );
  }
}

if (!xml.includes('android.hardware.camera')) {
  xml = xml.replace(
    '</manifest>',
    '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n</manifest>'
  );
}

if (!xml.includes('com.google.firebase.messaging.default_notification_channel_id')) {
  xml = xml.replace(
    '</application>',
    '    <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="dolaby_orders" />\n</application>'
  );
}

fs.writeFileSync(manifestPath, xml, 'utf8');
console.log('Updated AndroidManifest.xml with camera, internet, and FCM notification channel.');

// Ensure Arabic app name in strings.xml
const stringsPath = path.join(root, 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml');
if (fs.existsSync(stringsPath)) {
  let stringsXml = fs.readFileSync(stringsPath, 'utf8');
  stringsXml = stringsXml.replace(
    /<string name="app_name">[^<]*<\/string>/,
    '<string name="app_name">دولابي</string>'
  );
  stringsXml = stringsXml.replace(
    /<string name="title_activity_main">[^<]*<\/string>/,
    '<string name="title_activity_main">دولابي</string>'
  );
  fs.writeFileSync(stringsPath, stringsXml, 'utf8');
  console.log('Updated strings.xml with Arabic app name.');
}

// Optional: inject google-services.json from env secret for native FCM push
const googleServices = (process.env.ANDROID_GOOGLE_SERVICES_JSON || '').trim();
if (googleServices) {
  try {
    const parsed = JSON.parse(googleServices);
    if (!parsed || !parsed.project_info || !Array.isArray(parsed.client)) {
      throw new Error('Missing project_info or client array');
    }
    const gsPath = path.join(root, 'android', 'app', 'google-services.json');
    fs.writeFileSync(gsPath, googleServices, 'utf8');
    console.log('Wrote validated android/app/google-services.json for native FCM.');
  } catch (err) {
    console.warn('Skipping invalid ANDROID_GOOGLE_SERVICES_JSON:', err instanceof Error ? err.message : err);
  }
}

// Generate launcher mipmap PNGs from public/pwa-512x512.png if ImageMagick or Pillow is present
const srcIcon = path.join(root, 'public', 'pwa-512x512.png');
if (fs.existsSync(srcIcon)) {
  const sizes = [
    ['mipmap-mdpi', 48],
    ['mipmap-hdpi', 72],
    ['mipmap-xhdpi', 96],
    ['mipmap-xxhdpi', 144],
    ['mipmap-xxxhdpi', 192],
  ];
  let generated = false;
  try {
    const py = [
      'import os, sys',
      'from PIL import Image',
      `src = Image.open(${JSON.stringify(srcIcon)}).convert('RGBA')`,
      `sizes = ${JSON.stringify(sizes)}`,
      `res_dir = ${JSON.stringify(path.join(root, 'android', 'app', 'src', 'main', 'res'))}`,
      'for folder, px in sizes:',
      '    d = os.path.join(res_dir, folder)',
      '    if os.path.isdir(d):',
      '        img = src.resize((px, px), Image.LANCZOS)',
      '        for name in ("ic_launcher.png", "ic_launcher_round.png", "ic_launcher_foreground.png"):',
      '            img.save(os.path.join(d, name))',
    ].join('\n');
    execFileSync('python3', ['-c', py], { stdio: 'inherit' });
    generated = true;
    console.log('Generated Android launcher icons via Pillow.');
  } catch {
    // Fallback skipped if Pillow unavailable
  }
  if (!generated) {
    console.log('Launcher icon resize skipped (install Pillow or replace mipmap PNGs manually).');
  }
}
