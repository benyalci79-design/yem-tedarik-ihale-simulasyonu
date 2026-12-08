/**
 * Uygulamanın tek sürüm kaynağı.
 *
 * Bu dosya `scripts/bump-version.mjs` tarafından otomatik güncellenir.
 * Elle düzenlemek yerine şu komutu kullanın:
 *
 *   node scripts/bump-version.mjs --part patch
 *
 * `build` her yükseltmede artar ve Android `versionCode` olarak kullanılır.
 * Android `versionCode` tek yönlü artmak zorundadır; bu yüzden `build`
 * değerini asla küçültmeyin.
 */
module.exports = {
  version: '1.0.0',
  build: 1,
  updatedAt: '2026-12-01T00:00:00.000Z',
};
