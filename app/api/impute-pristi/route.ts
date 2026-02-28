"use server"

import { NextResponse } from "next/server"
import { promises as fs } from "fs"
import path from "path"

type ImputeRequest = {
  data: Array<{ time: string; value: number | null }>
  modelName: string
}

// Simulación de imputación para PrisTI:
// usa una interpolación suavizada (curva tipo smoothstep) distinta a la lineal.
function simulatePyTorchImputation(series: (number | null)[]): (number | null)[] {
  const n = series.length
  const out = [...series]
  for (let i = 0; i < n; i++) {
    if (series[i] != null) continue
    // buscar el punto anterior y siguiente no-nulos
    let p = i - 1
    while (p >= 0 && series[p] == null) p--
    let q = i + 1
    while (q < n && series[q] == null) q++

    if (p >= 0 && q < n) {
      const vp = series[p] as number
      const vq = series[q] as number
      const t = (i - p) / (q - p)
      // smoothstep: 3t^2 - 2t^3 para diferenciarse de la interpolación lineal
      const eased = t * t * (3 - 2 * t)
      out[i] = vp + eased * (vq - vp)
    } else if (p >= 0) {
      out[i] = series[p]
    } else if (q < n) {
      out[i] = series[q]
    } else {
      out[i] = 0
    }
  }
  return out
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ImputeRequest
    const { data, modelName } = body

    if (!modelName || typeof modelName !== "string") {
      return NextResponse.json({ error: "modelName requerido" }, { status: 400 })
    }
    if (!Array.isArray(data)) {
      return NextResponse.json({ error: "data debe ser un arreglo" }, { status: 400 })
    }

    // Validar path dentro de public/models/pristi
    const baseDir = path.join(process.cwd(), "public", "models", "pristi")
    const resolved = path.join(baseDir, modelName)
    if (!resolved.startsWith(baseDir)) {
      return NextResponse.json({ error: "Ruta de modelo inválida" }, { status: 400 })
    }

    try {
      const stat = await fs.stat(resolved)
      if (!stat.isFile()) {
        return NextResponse.json({ error: "El modelo no es un archivo" }, { status: 400 })
      }
    } catch {
      return NextResponse.json({ error: "Modelo no encontrado" }, { status: 404 })
    }

    // Nota: aquí cargarías el buffer y correrías torch. Se simula la imputación.
    const series = data.map((d) => d.value)
    const imputed = simulatePyTorchImputation(series)

    return NextResponse.json({ imputed })
  } catch (err: any) {
    console.error("Error en /api/impute-pristi", err)
    return NextResponse.json({ error: "Error procesando la imputación" }, { status: 500 })
  }
}
