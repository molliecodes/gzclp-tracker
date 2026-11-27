/**
 * Rasterises the Clawd icon SVGs into the PNGs the manifest and iOS need.
 *
 * iOS will not accept SVG for `apple-touch-icon`, and `purpose: maskable`
 * wants a real bitmap, so these can't just be referenced as vectors. The PNGs
 * are committed rather than built on deploy: they change about never, and
 * committing them keeps `sharp` out of the Pages build.
 *
 * Run after editing either SVG:  node scripts/make-icons.mjs
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import sharp from 'sharp'

const here = dirname(fileURLToPath(import.meta.url))
const pub = join(here, '..', 'public')

const JOBS = [
  { from: 'icon.svg', to: 'icon-192.png', size: 192 },
  { from: 'icon.svg', to: 'icon-512.png', size: 512 },
  // iOS home screen. 180 is the 3x size; iOS downsamples for other densities.
  { from: 'icon.svg', to: 'apple-touch-icon-180.png', size: 180 },
  { from: 'icon-maskable.svg', to: 'icon-maskable-512.png', size: 512 },
]

await mkdir(pub, { recursive: true })

for (const job of JOBS) {
  const svg = await readFile(join(pub, job.from))
  const png = await sharp(svg, { density: 384 })
    .resize(job.size, job.size, { fit: 'contain' })
    // Flattened onto the icon's own peach ground: iOS renders a transparent
    // home-screen icon on black, which looks broken.
    .flatten({ background: '#fff4ea' })
    .png({ compressionLevel: 9 })
    .toBuffer()
  await writeFile(join(pub, job.to), png)
  console.log(`${job.to.padEnd(28)} ${job.size}×${job.size}  ${(png.length / 1024).toFixed(1)} kB`)
}
