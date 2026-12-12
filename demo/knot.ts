// Sweep a circular cross-section along a trefoil. Keep both position and
// surface normal so rotating the knot also moves the highlights.
function mesh() {
  const points: number[] = []
  const { sin, cos, hypot, PI } = Math
  for (let i = 0; i < 480; i++) {
    const t = (i * PI) / 240
    const x = sin(t) + 2 * sin(2 * t),
      y = cos(t) - 2 * cos(2 * t),
      z = -sin(3 * t)
    const dx = cos(t) + 4 * cos(2 * t),
      dy = -sin(t) + 4 * sin(2 * t),
      dz = -3 * cos(3 * t)
    const xy = hypot(dx, dy),
      length = hypot(xy, dz)
    for (let j = 0; j < 96; j++) {
      const u = (j * PI) / 48,
        a = cos(u),
        b = sin(u) / length
      const nx = (-a * dy - b * dx * dz) / xy,
        ny = (a * dx - b * dy * dz) / xy,
        nz = b * xy
      points.push(x + 0.76 * nx, y + 0.76 * ny, z + 0.76 * nz, nx, ny, nz)
    }
  }
  return new Float32Array(points)
}

export function knot(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const vertices = mesh()
  const columns = 116,
    rows = 80
  const depth = new Float32Array(columns * rows)
  const pixels = new Uint8Array(columns * rows)
  const ramp = ' .:;-+=*ox%#@'
  canvas.width = columns * 12
  canvas.height = rows * 18
  ctx.font = 'bold 19px monospace'
  ctx.fillStyle = '#fafafa'
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let tilt = 0,
    turn = 0,
    last = -Infinity
  window.addEventListener('pointermove', (event) => {
    tilt = event.clientY / innerHeight - 0.5
    turn = event.clientX / innerWidth - 0.5
  })
  function draw(time: number) {
    if (!ctx) return
    const a = -0.24 + 0.27 * Math.sin(time * 0.00039) + tilt * 0.52
    const b = -0.34 + 0.42 * Math.sin(time * 0.00028) + turn * 0.76
    const s = Math.sin(a),
      c = Math.cos(a),
      p = Math.sin(b),
      q = Math.cos(b)
    depth.fill(-Infinity)
    pixels.fill(0)
    for (let i = 0; i < vertices.length; i += 6) {
      const x = vertices[i],
        y = vertices[i + 1],
        z = vertices[i + 2]
      const w = z * q - x * p
      const col = Math.floor(columns * (0.5 + (x * q + z * p) / 7.5))
      const row = Math.floor(rows * (0.5 - (y * c - w * s + 0.28) / 7.5))
      if (col < 0 || col >= columns || row < 0 || row >= rows) continue
      const k = row * columns + col,
        d = y * s + w * c
      if (d <= depth[k]) continue
      depth[k] = d
      const nx = vertices[i + 3],
        ny = vertices[i + 4],
        nz = vertices[i + 5]
      const nw = nz * q - nx * p
      const light = -0.46 * (nx * q + nz * p) + 0.69 * (ny * c - nw * s) + 0.56 * (ny * s + nw * c)
      const rim = 1 - Math.max(0, ny * s + nw * c)
      const intensity = 0.16 + 0.84 * Math.max(0, light) + 0.5 * rim ** 3
      pixels[k] = Math.min(ramp.length - 1, Math.round(intensity * (ramp.length - 1)))
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (let j = 0; j < rows; j++) {
      let line = ''
      for (let i = 0; i < columns; i++) line += ramp[pixels[j * columns + i]]
      ctx.fillText(line, 0, 16 + j * 18)
    }
  }
  function tick(time: number) {
    if (reduced.matches) return
    if (time - last >= 60) {
      draw(time)
      last = time
    }
    requestAnimationFrame(tick)
  }
  draw(0)
  if (!reduced.matches) requestAnimationFrame(tick)
  reduced.onchange = () => (reduced.matches ? draw(0) : requestAnimationFrame(tick))
}
