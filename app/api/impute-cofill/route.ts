"use server"

import { NextResponse } from "next/server"
import { promises as fs } from "fs"
import path from "path"

type ImputeRequest = {
  data: Array<{ time: string; value: number | null }>
  modelName: string
}

// Simulación de imputación Cofill: usa vecinos inmediatos, igual que otros mocks
function simulateCofillImputation(series: (number | null)[]): (number | null)[] {
  const n = series.length
  const out = [...series]
  for (let i = 0; i < n; i++) {
    if (series[i] != null) continue
    const left = i > 0 ? series[i - 1] : null
    const right = i + 1 < n ? series[i + 1] : null
    if (left != null && right != null) out[i] = (left + right) / 2
    else if (left != null) out[i] = left
    else if (right != null) out[i] = right
    else out[i] = 0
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

    // Validar path dentro de public/models/cofill
    const baseDir = path.join(process.cwd(), "public", "models", "cofill")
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

    const series = data.map((d) => d.value)
    const imputed = simulateCofillImputation(series)

    return NextResponse.json({ imputed })
  } catch (err: any) {
    console.error("Error en /api/impute-cofill", err)
    return NextResponse.json({ error: "Error procesando la imputación" }, { status: 500 })
  }
}
