import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  composeSharedText,
  ensureShareableMimeType,
} from '../shared/shareHelpers.ts';

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(buf.length >= 24, `PNG file too short: ${filePath}`);
  assert.ok(
    buf.subarray(0, 8).equals(pngSig),
    `Invalid PNG signature: ${filePath}`,
  );
  assert.equal(
    buf.subarray(12, 16).toString('ascii'),
    'IHDR',
    `Missing IHDR chunk: ${filePath}`,
  );
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function runTests() {
  // 1. composeSharedText deduplication & formatting
  assert.equal(
    composeSharedText({ title: 'Photo', text: '', url: '' }),
    'Photo',
  );
  assert.equal(
    composeSharedText({ title: 'Hello', text: 'Hello', url: '' }),
    'Hello',
  );
  assert.equal(
    composeSharedText({
      title: 'Article',
      text: 'Read Article at https://example.com/a',
      url: 'https://example.com/a',
    }),
    'Read Article at https://example.com/a',
  );
  assert.equal(
    composeSharedText({
      title: 'Title',
      text: 'Body',
      url: 'https://example.com',
    }),
    'Title\nBody\nhttps://example.com',
  );
  assert.equal(
    composeSharedText({
      title: 'https://example.com',
      text: null,
      url: 'https://example.com',
    }),
    'https://example.com',
  );
  assert.equal(composeSharedText({ title: '   ', text: '', url: null }), '');

  // 2. ensureShareableMimeType inference
  assert.equal(ensureShareableMimeType('photo.jpg', ''), 'image/jpeg');
  assert.equal(
    ensureShareableMimeType('photo.PNG', 'application/octet-stream'),
    'image/png',
  );
  assert.equal(ensureShareableMimeType('clip.mov', undefined), 'video/quicktime');
  assert.equal(ensureShareableMimeType('voice.m4a', null), 'audio/mp4');
  assert.equal(ensureShareableMimeType('doc.pdf', ''), 'application/pdf');
  assert.equal(
    ensureShareableMimeType('app.apk', 'application/octet-stream'),
    'application/vnd.android.package-archive',
  );
  assert.equal(ensureShareableMimeType('archive.zip', ''), 'application/zip');
  assert.equal(
    ensureShareableMimeType('image.jpg', 'image/webp'),
    'image/webp',
  );
  assert.equal(
    ensureShareableMimeType('README', ''),
    'application/octet-stream',
  );
  assert.equal(
    ensureShareableMimeType('unknown.xyz', ''),
    'application/octet-stream',
  );

  // 3. Validate public/manifest.webmanifest & icon files
  const rootDir = path.resolve(import.meta.dirname, '..');
  const manifestPath = path.join(rootDir, 'public', 'manifest.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    start_url: string;
    display: string;
    launch_handler?: { client_mode?: string[] };
    share_target?: {
      action?: string;
      method?: string;
      enctype?: string;
      params?: {
        title?: string;
        text?: string;
        url?: string;
        files?: Array<{ name?: string; accept?: string[] }>;
      };
    };
    icons?: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
  };

  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.launch_handler?.client_mode?.includes('focus-existing'));

  assert.equal(manifest.share_target?.action, '/share-target');
  assert.equal(manifest.share_target?.method, 'POST');
  assert.equal(manifest.share_target?.enctype, 'multipart/form-data');
  assert.equal(manifest.share_target?.params?.title, 'title');
  assert.equal(manifest.share_target?.params?.text, 'text');
  assert.equal(manifest.share_target?.params?.url, 'url');
  assert.equal(manifest.share_target?.params?.files?.[0]?.name, 'media');
  assert.ok((manifest.share_target?.params?.files?.[0]?.accept?.length ?? 0) > 0);

  const expectedPngSizes = new Map<string, number>([
    ['/icons/icon-192.png', 192],
    ['/icons/icon-512.png', 512],
    ['/icons/icon-maskable-512.png', 512],
  ]);

  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 4);
  for (const icon of manifest.icons) {
    const filePath = path.join(rootDir, 'public', icon.src.replace(/^\//, ''));
    assert.ok(fs.existsSync(filePath), `Missing icon file: ${filePath}`);
    if (icon.type === 'image/png') {
      const dims = readPngDimensions(filePath);
      const expected = expectedPngSizes.get(icon.src);
      assert.ok(expected, `Unexpected PNG icon path: ${icon.src}`);
      assert.equal(dims.width, expected);
      assert.equal(dims.height, expected);
    }
  }

  // Also verify apple-touch-icon.png (180x180)
  const appleIconDims = readPngDimensions(
    path.join(rootDir, 'public', 'icons', 'apple-touch-icon.png'),
  );
  assert.equal(appleIconDims.width, 180);
  assert.equal(appleIconDims.height, 180);

  console.log('All share target & manifest unit tests passed!');
}

runTests();
