import { useEffect, useRef } from 'react'
import type { BackgroundProps } from '../types'
import { fragmentShader, vertexShader } from './shaders'

/**
 * The default background: one WebGL canvas drawing a parallax starfield, nebula, shooting
 * stars and the warp between spaces. It reads the camera each frame, so it never re-renders.
 */
export function StarfieldBackground({ camera, warp, arriving, accent }: BackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const accentRef = useRef(accent)
  accentRef.current = accent

  useEffect(() => {
    const canvas = canvasRef.current!
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' })
    if (!gl) return // The CSS gradient behind the canvas stays visible.

    const program = link(gl, vertexShader, fragmentShader)
    gl.useProgram(program)
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    // One triangle that covers the screen.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'a_position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    const u = (name: string) => gl.getUniformLocation(program, name)
    const uniforms = {
      res: u('u_res'),
      time: u('u_time'),
      cam: u('u_cam'),
      zoom: u('u_zoom'),
      pointer: u('u_pointer'),
      warp: u('u_warp'),
      arrive: u('u_arrive'),
      travel: u('u_travel'),
      accent: u('u_accent'),
      dpr: u('u_dpr'),
    }

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
    const onPointer = (event: PointerEvent) => {
      pointer.tx = (event.clientX / innerWidth) * 2 - 1
      pointer.ty = (event.clientY / innerHeight) * 2 - 1
    }
    addEventListener('pointermove', onPointer)

    const color = hexToRgb(accentRef.current)
    // How far the warp has flown. It only grows, so streaks never fly backwards.
    let travel = 0
    let frame = 0
    let last = performance.now()
    const start = last
    const draw = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      const dpr = Math.min(devicePixelRatio, 2)
      const width = Math.round(canvas.clientWidth * dpr)
      const height = Math.round(canvas.clientHeight * dpr)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
        gl.viewport(0, 0, width, height)
      }
      // Ease the pointer and the accent so parallax and colour changes glide.
      const ease = 1 - Math.exp(-dt * 3)
      pointer.x += (pointer.tx - pointer.x) * ease
      pointer.y += (pointer.ty - pointer.y) * ease
      const target = hexToRgb(accentRef.current)
      for (let i = 0; i < 3; i++) color[i] += (target[i] - color[i]) * (1 - Math.exp(-dt * 2))

      gl.uniform2f(uniforms.res, width, height)
      gl.uniform1f(uniforms.time, (now - start) / 1000)
      gl.uniform2f(uniforms.cam, camera.x.get(), camera.y.get())
      gl.uniform1f(uniforms.zoom, camera.zoom.get())
      gl.uniform2f(uniforms.pointer, pointer.x, pointer.y)
      const w = warp.get()
      travel += dt * w * 3
      gl.uniform1f(uniforms.warp, w)
      gl.uniform1f(uniforms.arrive, arriving.get() ? 1 : 0)
      gl.uniform1f(uniforms.travel, travel % 1000)
      gl.uniform3f(uniforms.accent, color[0], color[1], color[2])
      gl.uniform1f(uniforms.dpr, dpr)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)

    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('pointermove', onPointer)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    }
  }, [camera, warp, arriving])

  return <canvas ref={canvasRef} className="cc-starfield" aria-hidden />
}

function link(gl: WebGLRenderingContext, vertex: string, fragment: string): WebGLProgram {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader failed to compile: ${gl.getShaderInfoLog(shader)}`)
    return shader
  }
  const program = gl.createProgram()!
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex))
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Shader failed to link: ${gl.getProgramInfoLog(program)}`)
  return program
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value
  const n = parseInt(full, 16)
  return Number.isNaN(n) ? [0.4, 0.6, 1] : [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
