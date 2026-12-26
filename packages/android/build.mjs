import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
if (existsSync('local.env')) process.loadEnvFile('local.env')
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
if (!sdk) throw Error('Set ANDROID_HOME to the Android SDK directory')
const tools = join(sdk, 'build-tools', '35.0.0')
const platform = join(sdk, 'platforms', 'android-35', 'android.jar')
const jdk = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin') : ''
const key = join(homedir(), '.android', 'debug.keystore')
const apk = 'dist/Aura-debug.apk'
const run = (bin, ...args) => execFileSync(bin, args, {stdio:'inherit'})
const java = (...args) => run(join(jdk, 'java'), ...args)
const aapt = (...args) => run(join(tools, 'aapt2'), ...args)

rmSync('dist', {recursive:true, force:true})
mkdirSync('dist/classes', {recursive:true})
aapt('compile', '--dir', 'res', '-o', 'dist/res.zip')
aapt('link', '--debug-mode', '-I', platform, '--manifest', 'AndroidManifest.xml',
  '-o', 'dist/base.apk', 'dist/res.zip')
run(join(jdk, 'javac'), '-encoding', 'UTF-8', '--release', '8', '-classpath', platform,
  '-d', 'dist/classes', 'MainActivity.java', 'ReminderReceiver.java', 'ReminderPlan.java')
// Keep the host-side regression tests out of classes.dex.
run(join(jdk, 'javac'), '-encoding', 'UTF-8', '-classpath', 'dist/classes',
  '-d', 'dist/tests', 'test/ReminderPlanTest.java')
java('-cp', ['dist/classes', 'dist/tests'].join(process.platform === 'win32' ? ';' : ':'),
  'app.aura.companion.ReminderPlanTest')
run(join(jdk, 'jar'), 'cf', 'dist/classes.jar', '-C', 'dist/classes', '.')
java('-cp', join(tools, 'lib', 'd8.jar'), 'com.android.tools.r8.D8',
  '--lib', platform, '--min-api', '26', '--output', 'dist', 'dist/classes.jar')
// JAR normalizes nested asset paths to ZIP separators on Windows.
cpSync('../web/dist/index.html', 'dist/assets/index.html')
cpSync('../web/dist/assets', 'dist/assets/assets', {recursive:true})
run(join(jdk, 'jar'), 'uf', 'dist/base.apk', '-C', 'dist', 'classes.dex', '-C', 'dist', 'assets')
run(join(tools, 'zipalign'), '-f', '4', 'dist/base.apk', 'dist/aligned.apk')
if (!existsSync(key)) {
  mkdirSync(join(homedir(), '.android'), {recursive:true})
  run(join(jdk, 'keytool'), '-genkeypair', '-keystore', key, '-alias', 'androiddebugkey',
    '-storepass', 'android', '-keypass', 'android', '-keyalg', 'RSA', '-validity', '10000',
    '-dname', 'CN=Android Debug,O=Android,C=US')
}
const sign = (...args) => java('-jar', join(tools, 'lib', 'apksigner.jar'), ...args)
sign('sign', '--ks', key, '--ks-key-alias', 'androiddebugkey', '--ks-pass', 'pass:android',
  '--out', apk, 'dist/aligned.apk')
sign('verify', '--verbose', apk)
const entries = execFileSync(join(jdk, 'jar'), ['tf', apk], {encoding:'utf8'}).split(/\r?\n/)
for (const name of ['index.html', ...readdirSync('../web/dist/assets').map(file => 'assets/' + file)]) {
  if (!entries.includes('assets/' + name)) throw Error('Missing APK asset: ' + name)
}
console.log('Built packages/android/' + apk)
