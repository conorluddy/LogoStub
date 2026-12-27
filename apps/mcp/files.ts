import {
  constants,
  linkSync,
  openSync,
  closeSync,
  writeFileSync,
  unlinkSync,
  realpathSync,
  fstatSync,
  readFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { limits, requireThat } from '../../packages/contracts/index.ts'

const directory = process.env.LOGOSTUB_PROJECT_ROOT ?? process.env.WORDMARK_PROJECT_ROOT
const root = directory ? realpathSync(directory) : null
function target(filename: string) {
  requireThat(
    root && realpathSync(root) === root,
    'INVALID_INPUT',
    'Configure LOGOSTUB_PROJECT_ROOT or use inline data.',
    'filename',
  )
  requireThat(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,112}\.json$/.test(filename),
    'INVALID_INPUT',
    'Use a JSON filename within the configured directory.',
    'filename',
  )
  return join(root, filename)
}
export function readProject(filename: string) {
  const fd = openSync(
    target(filename),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )
  try {
    const stat = fstatSync(fd)
    requireThat(
      stat.isFile() && stat.nlink === 1 && stat.size <= limits.project,
      'INVALID_INPUT',
      'Choose a regular project file under 20 MiB.',
    )
    return readFileSync(fd, 'utf8')
  } finally {
    closeSync(fd)
  }
}
export function writeProject(filename: string, json: string) {
  const path = target(filename)
  const temporary = target(randomUUID() + '.json')
  const fd = openSync(temporary, 'wx', 0o600)
  try {
    writeFileSync(fd, json)
    // Hard-link creation fails atomically if the destination already exists.
    linkSync(temporary, path)
  } finally {
    closeSync(fd)
    unlinkSync(temporary)
  }
}
