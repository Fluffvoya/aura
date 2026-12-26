import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
if (existsSync('local.env')) process.loadEnvFile('local.env')
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
const binary = process.env.ADB_PATH || join(sdk, 'platform-tools', 'adb')
const serial = process.argv[2] || process.env.ANDROID_SERIAL
const adb = (...args) => execFileSync(binary, args, {stdio:'inherit'})

if (serial && /^127\.0\.0\.1:\d+$/.test(serial)) adb('connect', serial)
const target = serial ? ['-s', serial] : []
adb(...target, 'install', '--no-incremental', '-r', 'dist/Aura-debug.apk')
adb(...target, 'shell', 'am', 'start', '-W', '-n', 'app.aura.companion/.MainActivity')
console.log('Open chrome://inspect/#devices in Chrome to inspect Aura.')
