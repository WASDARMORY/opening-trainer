import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { EnginePool, type Transport } from '../src/services/engine'

/** The same Stockfish build the app uses, run under Node. */
export function nodePool(size = 2) {
  const file = createRequire(import.meta.url).resolve('stockfish/bin/stockfish-19-lite-single.js')
  return new EnginePool((): Transport => {
    const child = spawn(process.execPath, [file], { stdio: ['pipe', 'pipe', 'ignore'] })
    const lines = createInterface({ input: child.stdout })
    return {
      send: (l) => void child.stdin.write(l + '\n'),
      listen: (f) => void lines.on('line', f),
      close: () => void child.kill(),
    }
  }, size)
}
