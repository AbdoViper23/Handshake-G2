// Prints which variables from .env.example are set (true/false). Never prints values.
import { existsSync } from 'node:fs'
import { envStatus, readEnvExampleNames } from './env-names.ts'

if (existsSync('.env')) process.loadEnvFile('.env')

const status = envStatus(readEnvExampleNames(), process.env)
const width = Math.max(...Object.keys(status).map(n => n.length))
for (const [name, set] of Object.entries(status)) console.log(`${name.padEnd(width)}  ${set}`)
console.log(existsSync('.env') ? '\n(.env found)' : '\n(no .env file: demo mode only)')
