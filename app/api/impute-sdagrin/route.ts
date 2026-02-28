"use server"

import { NextResponse } from "next/server"
import { promises as fs } from "fs"
import path from "path"

type ImputeRequest = {
  data: Array<{ time: string; value: number | null }>
  modelName: string
}

// Simulación de imputación SdaGrin (versión diferenciada):
// usa un KNN simple ponderado por distancia sobre los 4 vecinos más cercanos.
function simulateSdagrinImputation(series: (number | null)[]): (number | null)[] {
  const n = series.length
  const out = [...series]
  for (let i = 0; i < n; i++) {
    if (series[i] != null) continue
    const candidates: Array<{ d: number; v: number }> = []
    for (let j = 0; j < n; j++) {
      if (series[j] == null) continue
      candidates.push({ d: Math.abs(j - i), v: series[j] as number })
    }
    candidates.sort((a, b) => a.d - b.d)
    const pick = candidates.slice(0, Math.min(4, candidates.length))
    if (!pick.length) {
      out[i] = 0
      continue
    }
    let num = 0
    let den = 0
    for (const c of pick) {
      const w = 1 / (c.d + 1)
      num += c.v * w
      den += w
    }
    out[i] = den > 0 ? num / den : 0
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

    // Validar path dentro de public/models/sdagrin
    const baseDir = path.join(process.cwd(), "public", "models", "sdagrin")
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

    // Nota: aquí cargarías el checkpoint real; se simula la imputación.
    const series = data.map((d) => d.value)
    const imputed = simulateSdagrinImputation(series)

    return NextResponse.json({ imputed })
  } catch (err: any) {
    console.error("Error en /api/impute-sdagrin", err)
    return NextResponse.json({ error: "Error procesando la imputación" }, { status: 500 })
  }
}
