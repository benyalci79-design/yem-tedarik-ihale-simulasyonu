#!/usr/bin/env node
/**
 * version.js dosyasını yükseltir ve sürümü projedeki diğer yerlere dağıtır.
 *
 * Kullanım:
 *   node scripts/bump-version.mjs                    # patch +build
 *   node scripts/bump-version.mjs --part minor       # minor +build
 *   node scripts/bump-version.mjs --part major       # major +build
 *   node scripts/bump-version.mjs --set 1.4.2        # sürümü elle ayarla
 *   node scripts/bump-version.mjs --sync-only        # sadece dağıt, artırma
 *   node scripts/bump-version.mjs --dry-run          # hiçbir dosyayı yazma
 *
 * Güncellenen dosyalar:
 *   version.js                              (tek kaynak)
 *   frontend/package.json                   (version)
 *   frontend/package-lock.json              (version)
 *   frontend/src/assets/version.json        (arayüzde gösterilen sürüm)
 *   frontend/android/app/build.gradle       (versionCode / versionName)
 *
 * GitHub Actions kullanıldığında `version`, `build`, `versionCode` ve `tag`
 * çıktıları GITHUB_OUTPUT dosyasına yazılır.
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback = undefined) => {
  const prefix = `--${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
};

const dryRun = flag('dry-run');
const syncOnly = flag('sync-only');
const keepBuild = flag('keep-build');
const part = option('part', 'patch');
const explicit = option('set');

if (!['patch', 'minor', 'major'].includes(part)) {
  fail(`Geçersiz --part değeri: ${part} (patch|minor|major)`);
}

const versionFile = path.join(root, 'version.js');
const current = require(versionFile);

function fail(message) {
  console.error(`bump-version: ${message}`);
  process.exit(1);
}

function parseSemver(value) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(value).trim());
  if (!match) fail(`Geçersiz sürüm: ${value} (örn. 1.2.3)`);
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

function formatSemver({ major, minor, patch: patchPart }) {
  return `${major}.${minor}.${patchPart}`;
}

function bumpSemver(version, kind) {
  const parsed = parseSemver(version);
  if (kind === 'major') return formatSemver({ major: parsed.major + 1, minor: 0, patch: 0 });
  if (kind === 'minor') return formatSemver({ major: parsed.major, minor: parsed.minor + 1, patch: 0 });
  return formatSemver({ ...parsed, patch: parsed.patch + 1 });
}

const previousVersion = String(current.version);
const previousBuild = Number(current.build) || 0;

const nextVersion = syncOnly ? previousVersion : explicit ? formatSemver(parseSemver(explicit)) : bumpSemver(previousVersion, part);
const nextBuild = syncOnly || keepBuild ? previousBuild : previousBuild + 1;

if (!syncOnly && nextBuild <= previousBuild) {
  fail('build numarası artmadı; Android versionCode tek yönlü artmalıdır.');
}

const next = {
  version: nextVersion,
  build: nextBuild,
  updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
};

/**
 * version.js dosyasını okunabilir biçimde yeniden yazar.
 */
function renderVersionFile() {
  return `/**
 * Uygulamanın tek sürüm kaynağı.
 *
 * Bu dosya \`scripts/bump-version.mjs\` tarafından otomatik güncellenir.
 * Elle düzenlemek yerine şu komutu kullanın:
 *
 *   node scripts/bump-version.mjs --part patch
 *
 * \`build\` her yükseltmede artar ve Android \`versionCode\` olarak kullanılır.
 * Android \`versionCode\` tek yönlü artmak zorundadır; bu yüzden \`build\`
 * değerini asla küçültmeyin.
 */
module.exports = {
  version: '${next.version}',
  build: ${next.build},
  updatedAt: '${next.updatedAt}',
};
`;
}

function writeIfChanged(file, content) {
  const absolute = path.join(root, file);
  const before = existsSync(absolute) ? readFileSync(absolute, 'utf8') : null;
  if (before === content) return false;
  if (dryRun) {
    console.log(`  (dry-run) ${file}`);
    return true;
  }
  mkdirSync(path.dirname(absolute), { recursive: true });
  writeFileSync(absolute, content, 'utf8');
  console.log(`  güncellendi: ${file}`);
  return true;
}

/** package.json sürümünü günceller. */
function syncPackageJson() {
  const file = 'frontend/package.json';
  const absolute = path.join(root, file);
  if (!existsSync(absolute)) return;
  const json = JSON.parse(readFileSync(absolute, 'utf8'));
  json.version = next.version;
  writeIfChanged(file, `${JSON.stringify(json, null, 2)}\n`);
}

/** package-lock.json içindeki kök sürüm alanlarını günceller. */
function syncPackageLock() {
  const file = 'frontend/package-lock.json';
  const absolute = path.join(root, file);
  if (!existsSync(absolute)) return;
  const json = JSON.parse(readFileSync(absolute, 'utf8'));
  json.version = next.version;
  if (json.packages && json.packages['']) json.packages[''].version = next.version;
  writeIfChanged(file, `${JSON.stringify(json, null, 2)}\n`);
}

/** Arayüzde gösterilen sürüm bilgisini yazar. */
function syncWebVersion() {
  const payload = {
    version: next.version,
    build: next.build,
    versionCode: next.build,
    updatedAt: next.updatedAt,
  };
  writeIfChanged('frontend/src/assets/version.json', `${JSON.stringify(payload, null, 2)}\n`);
}

/** Capacitor tarafından üretilen Android projesinin sürüm alanlarını günceller. */
function syncAndroidGradle() {
  const file = 'frontend/android/app/build.gradle';
  const absolute = path.join(root, file);
  if (!existsSync(absolute)) {
    console.log(`  atlandı (Android projesi yok): ${file}`);
    return;
  }
  let content = readFileSync(absolute, 'utf8');
  const original = content;

  content = content.replace(/versionCode\s*=?\s*\d+/, `versionCode ${next.build}`);
  content = content.replace(/versionName\s*=?\s*"[^"]*"/, `versionName "${next.version}"`);

  if (content === original) {
    console.log(`  değişiklik yok: ${file}`);
    return;
  }
  if (dryRun) {
    console.log(`  (dry-run) ${file}`);
    return;
  }
  writeFileSync(absolute, content, 'utf8');
  console.log(`  güncellendi: ${file}`);
}

console.log(`Sürüm: ${previousVersion} (build ${previousBuild}) -> ${next.version} (build ${next.build})`);
writeIfChanged('version.js', renderVersionFile());
syncPackageJson();
syncPackageLock();
syncWebVersion();
syncAndroidGradle();

const outputs = {
  version: next.version,
  build: String(next.build),
  versionCode: String(next.build),
  tag: `v${next.version}`,
};

const githubOutput = process.env.GITHUB_OUTPUT;
if (githubOutput) {
  const lines = Object.entries(outputs)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  writeFileSync(githubOutput, `${lines}\n`, { flag: 'a' });
}

if (process.env.GITHUB_STEP_SUMMARY) {
  writeFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Sürüm\n\n| Alan | Değer |\n| --- | --- |\n| version | ${next.version} |\n| build / versionCode | ${next.build} |\n`,
    { flag: 'a' },
  );
}

console.log(JSON.stringify(outputs, null, 2));
