"use client"

import { useEffect, useMemo, useState } from "react"
import { computeImputationFor, imputeWithPristi, ImputationMethod, TimeSeriesPoint } from "@/lib/imputation-methods"
import { cn } from "@/lib/utils"

export type { TimeSeriesPoint }

const methodColors: Record<ImputationMethod, string> = {
  knn: "#10b981",
  linear: "#ec4899",
  moving: "#06b6d4",
  pristi: "#111827",
  sdagrin: "#4b5563",
  cofill: "#0ea5e9",
}

interface Props {
  data: TimeSeriesPoint[]
  selectedMethods: Set<string>
  pytorchModelName: string
}

export default function TimeSeriesChart({ data, selectedMethods, pytorchModelName }: Props) {
  const [imputed, setImputed] = useState<Record<ImputationMethod, (number | null)[]>>({} as Record<ImputationMethod, (number | null)[]>)
  const base = useMemo<(number | null)[]>(() => data.map((d) => d.value), [data])

  useEffect(() => {
    let active = true
    const run = async () => {
      const entries = Array.from(selectedMethods) as ImputationMethod[]
      const out: Partial<Record<ImputationMethod, (number | null)[]>> = {}
      for (const m of entries) {
        if (m === "pristi") {
          out[m] = await imputeWithPristi(data, pytorchModelName)
        } else {
          out[m] = computeImputationFor(base, m)
        }
      }
      if (active) setImputed(out as Record<ImputationMethod, (number | null)[]>)
    }
    run()
    return () => {
      active = false
    }
  }, [selectedMethods, pytorchModelName, base, data])

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <header className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-slate-900">Serie temporal</h2>
        <p className="text-sm text-slate-600">Huecos imputados según los métodos seleccionados.</p>
      </header>
      <div className="mt-4 overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="px-2 py-1 text-slate-700">Tiempo</th>
              <th className="px-2 py-1 text-slate-700">Valor</th>
              {Array.from(selectedMethods).map((m) => (
                <th key={m} className="px-2 py-1 text-slate-700">
                  {m}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((point, idx) => (
              <tr key={point.time} className="border-b border-slate-100">
                <td className="px-2 py-1 font-mono text-xs text-slate-700">{point.time}</td>
                <td className="px-2 py-1">
                  {point.value == null ? <span className="text-rose-600 font-semibold">● falta</span> : point.value.toFixed(2)}
                </td>
                {Array.from(selectedMethods).map((m) => {
                  const serie = imputed[m as ImputationMethod] || []
                  const val = serie[idx]
                  return (
                    <td key={m} className="px-2 py-1">
                      {val == null ? (
                        "-"
                      ) : (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold",
                            "text-white",
                          )}
                          style={{ background: methodColors[m as ImputationMethod] }}
                        >
                          {val.toFixed(2)}
                        </span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
