import { useEffect, useMemo, useState } from "react"
import "./App.css"
import { NativeMethods } from "./services/websocket/NativeMethods"
import type { IPageSOBP, IUSBConnectedPen, RawDot, RawStroke, StrokesBySobpDto } from "./services/websocket/IUSBConnectedPen"

type PageEntry = {
  key: string
  sobp: IPageSOBP
  strokes: RawStroke[]
}

const getDots = (stroke: RawStroke): RawDot[] => {
  const dots = stroke.dotArray ?? stroke.DotArray ?? []
  return Array.isArray(dots) ? dots : []
}

const toPoint = (dot: RawDot) => {
  const x = typeof dot.x === "number" ? dot.x : dot.X
  const y = typeof dot.y === "number" ? dot.y : dot.Y
  if (typeof x !== "number" || typeof y !== "number") return null
  return { x, y }
}

const toNumber = (value: unknown, fallback = 0) => (typeof value === "number" ? value : fallback)

const toStringOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null)

const triggerJsonDownload = (payload: unknown, fileName: string) => {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  URL.revokeObjectURL(url)
}

type NeoStudioStroke = {
  id: string
  color: string
  startTime: number
  endTime: number
  brushType: number
  dotCount: number
  points: Array<{ x: number; y: number; f: number; dt: number }>
  dots: string
}

const normalizeStroke = (stroke: RawStroke, strokeIndex: number, pageKey: string): NeoStudioStroke => {
  const dotArray = getDots(stroke)
  const strokeRecord = stroke as Record<string, unknown>
  const points = dotArray
    .map((dot, dotIndex) => {
      const basePoint = toPoint(dot)
      if (!basePoint) return null
      const record = dot as Record<string, unknown>
      const time = typeof record.time === "number" ? record.time : typeof record.Time === "number" ? record.Time : null
      const prevRecord = dotIndex > 0 ? (dotArray[dotIndex - 1] as Record<string, unknown>) : null
      const prevTime = prevRecord && typeof prevRecord.time === "number"
        ? prevRecord.time
        : prevRecord && typeof prevRecord.Time === "number"
          ? prevRecord.Time
          : null
      const fallbackDt = dotIndex === 0 || time == null || prevTime == null ? 0 : Math.max(0, time - prevTime)
      return {
        x: basePoint.x,
        y: basePoint.y,
        f: typeof record.f === "number" ? record.f : typeof record.F === "number" ? record.F : 0,
        dt: typeof record.deltaTime === "number"
          ? record.deltaTime
          : typeof record.DeltaTime === "number"
            ? record.DeltaTime
            : fallbackDt,
      }
    })
    .filter((point): point is { x: number; y: number; f: number; dt: number } => Boolean(point))

  const firstDotRecord = dotArray[0] as Record<string, unknown> | undefined
  const lastDotRecord = dotArray[dotArray.length - 1] as Record<string, unknown> | undefined
  const firstDotTime = firstDotRecord && typeof firstDotRecord.time === "number"
    ? firstDotRecord.time
    : firstDotRecord && typeof firstDotRecord.Time === "number"
      ? firstDotRecord.Time
      : 0
  const lastDotTime = lastDotRecord && typeof lastDotRecord.time === "number"
    ? lastDotRecord.time
    : lastDotRecord && typeof lastDotRecord.Time === "number"
      ? lastDotRecord.Time
      : firstDotTime

  return {
    id: typeof strokeRecord.id === "string"
      ? strokeRecord.id
      : typeof strokeRecord.key === "string"
        ? strokeRecord.key
        : `${pageKey}-stroke-${strokeIndex}`,
    color: typeof strokeRecord.color === "string" ? strokeRecord.color : "#000000",
    startTime: toNumber(strokeRecord.startTime, firstDotTime),
    endTime: toNumber(strokeRecord.endTime, lastDotTime),
    brushType: toNumber(strokeRecord.brushType, 0),
    dotCount: toNumber(strokeRecord.dotCount, points.length),
    points,
    dots: typeof strokeRecord.dots === "string" ? strokeRecord.dots : "",
  }
}

const buildPageEntries = (items: StrokesBySobpDto[]): PageEntry[] => {
  const pageMap = new Map<string, PageEntry>()
  for (const block of items) {
    const sobp = block.sobp ?? block.Sobp
    if (!sobp) continue
    const key = `${sobp.section}-${sobp.owner}-${sobp.book}-${sobp.page}`
    const strokes = block.strokes ?? block.Strokes ?? []
    if (!pageMap.has(key)) {
      pageMap.set(key, { key, sobp, strokes: [] })
    }
    pageMap.get(key)!.strokes.push(...strokes)
  }

  return Array.from(pageMap.values()).sort((a, b) => a.sobp.page - b.sobp.page)
}

const drawPageToCanvas = (canvas: HTMLCanvasElement, page: PageEntry | null) => {
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  if (!page) return

  const allPoints = page.strokes
    .flatMap(stroke => getDots(stroke).map(toPoint).filter((p): p is { x: number; y: number } => Boolean(p)))

  if (allPoints.length === 0) {
    ctx.fillStyle = "#94a3b8"
    ctx.font = "16px sans-serif"
    ctx.textAlign = "center"
    ctx.fillText("해당 페이지에 렌더링 가능한 점 데이터가 없습니다.", canvas.width / 2, canvas.height / 2)
    return
  }

  const minX = Math.min(...allPoints.map(p => p.x))
  const maxX = Math.max(...allPoints.map(p => p.x))
  const minY = Math.min(...allPoints.map(p => p.y))
  const maxY = Math.max(...allPoints.map(p => p.y))

  const padding = 24
  const drawWidth = Math.max(1, maxX - minX)
  const drawHeight = Math.max(1, maxY - minY)
  const scaleX = (canvas.width - padding * 2) / drawWidth
  const scaleY = (canvas.height - padding * 2) / drawHeight
  const scale = Math.min(scaleX, scaleY)

  ctx.strokeStyle = "#0f172a"
  ctx.lineWidth = 1.6
  ctx.lineJoin = "round"
  ctx.lineCap = "round"

  for (const stroke of page.strokes) {
    const points = getDots(stroke)
      .map(toPoint)
      .filter((p): p is { x: number; y: number } => Boolean(p))
    if (points.length < 2) continue

    ctx.beginPath()
    for (let i = 0; i < points.length; i++) {
      const px = padding + (points[i].x - minX) * scale
      const py = padding + (points[i].y - minY) * scale
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()
  }
}

function App() {
  const [devices, setDevices] = useState<IUSBConnectedPen[]>([])
  const [isConnecting, setIsConnecting] = useState(false)
  const [selectedMac, setSelectedMac] = useState<string | null>(null)
  const [loadingStrokes, setLoadingStrokes] = useState(false)
  const [pages, setPages] = useState<PageEntry[]>([])
  const [currentPageIndex, setCurrentPageIndex] = useState(0)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isNeoStudioWantedOn, setIsNeoStudioWantedOn] = useState(false)
  const [isNeoStudioRunning, setIsNeoStudioRunning] = useState<boolean | null>(null)

  const currentPage = pages[currentPageIndex] ?? null
  const launchUrl = "StrokeReaderDemoApp://"

  const checkNeoStudioRunning = async (timeoutMs = 2000): Promise<boolean> => {
    const version = await Promise.race([
      (async () => {
        try {
          const value = await NativeMethods.GetAutomationVersion()
          return typeof value === "string" && value.length > 0 ? value : null
        } catch {
          return null
        }
      })(),
      new Promise<null>(resolve => {
        window.setTimeout(() => resolve(null), timeoutMs)
      }),
    ])

    return version !== null
  }

  const fireDeepLink = () => {
    try {
      const anchor = document.createElement("a")
      anchor.href = launchUrl
      anchor.style.display = "none"
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
    } catch (error) {
      console.error("딥링크 실행 실패", error)
    }
  }

  const handleToggleNeoStudio = async (nextOn: boolean) => {
    if (nextOn) {
      const shouldLaunch = window.confirm("윈도우즈 앱(StrokeReaderDemoApp)을 실행할까요?")
      if (!shouldLaunch) return
      setIsNeoStudioWantedOn(true)
      fireDeepLink()
      const running = await checkNeoStudioRunning(2500)
      setIsNeoStudioRunning(running)
      return
    }

    const shouldExit = window.confirm("윈도우즈 앱(StrokeReaderDemoApp)을 종료할까요?")
    if (!shouldExit) return

    try {
      await NativeMethods.Exit()
    } catch (error) {
      console.error("NeoStudio 종료 요청 실패", error)
    } finally {
      setIsNeoStudioWantedOn(false)
    }
  }

  useEffect(() => {
    let mounted = true
    setIsConnecting(true)

    void NativeMethods.StartReadingUSBConnections({
      callBackFunc: ({ devices: nextDevices }) => {
        if (!mounted) return
        setDevices(nextDevices)
      },
    })
      .catch((error: unknown) => {
        console.error(error)
        if (mounted) setErrorMessage("USB 연결 상태 수신 시작에 실패했습니다.")
      })
      .finally(() => {
        if (mounted) setIsConnecting(false)
      })

    return () => {
      mounted = false
      void NativeMethods.StopReadingUSBConnections()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const check = async () => {
      const running = await checkNeoStudioRunning(1500)
      if (cancelled) return
      setIsNeoStudioRunning(running)
    }

    void check()
    const timerId = window.setInterval(() => {
      void check()
    }, 3000)

    return () => {
      cancelled = true
      window.clearInterval(timerId)
    }
  }, [])

  const selectedPen = useMemo(
    () => devices.find(device => device.mac === selectedMac) ?? null,
    [devices, selectedMac],
  )

  const handleReloadPens = async () => {
    try {
      setErrorMessage(null)
      await NativeMethods.ReloadPens()
    } catch (error) {
      console.error(error)
      setErrorMessage("펜 목록 새로고침에 실패했습니다.")
    }
  }

  const handleSelectPen = async (mac: string) => {
    setSelectedMac(mac)
    setLoadingStrokes(true)
    setErrorMessage(null)
    try {
      const [items] = await NativeMethods.ReadOfflineStrokes(mac)
      const nextPages = buildPageEntries(items)
      setPages(nextPages)
      setCurrentPageIndex(0)
    } catch (error) {
      console.error(error)
      setPages([])
      setCurrentPageIndex(0)
      setErrorMessage("오프라인 스트로크를 읽지 못했습니다. NCode 범위를 확인해 주세요.")
    } finally {
      setLoadingStrokes(false)
    }
  }

  const exportCurrentPageJson = () => {
    if (!currentPage || !selectedPen) return

    const normalizedStrokes = currentPage.strokes.map((stroke, index) => normalizeStroke(stroke, index, currentPage.key))
    const firstStrokeRecord = currentPage.strokes[0] as Record<string, unknown> | undefined
    const pageRecord = currentPage.sobp as unknown as Record<string, unknown>
    const nid = toStringOrNull(pageRecord.noteUuid)
      ?? toStringOrNull(firstStrokeRecord?.noteUuid)
      ?? `${currentPage.key}_note_temp`
    const pid = toStringOrNull(pageRecord.pageUuid)
      ?? toStringOrNull(firstStrokeRecord?.pageUuid)
      ?? `${currentPage.key}_page_temp`

    const basePage = {
      section: currentPage.sobp.section,
      owner: currentPage.sobp.owner,
      bookCode: currentPage.sobp.book,
      pageNumber: currentPage.sobp.page,
      nid,
      pid,
    }

    const rawPayload = [{
      ...basePage,
      strokes: normalizedStrokes.map(stroke => ({
        id: stroke.id,
        color: stroke.color,
        startTime: stroke.startTime,
        endTime: stroke.endTime,
        brushType: stroke.brushType,
        dotCount: stroke.dotCount,
        points: [],
        dots: stroke.dots,
      })),
    }]

    const parsedPayload = [{
      ...basePage,
      strokes: normalizedStrokes.map(stroke => ({
        id: stroke.id,
        color: stroke.color,
        startTime: stroke.startTime,
        endTime: stroke.endTime,
        brushType: stroke.brushType,
        dotCount: stroke.dotCount,
        points: stroke.points,
        dots: stroke.dots,
      })),
    }]

    const baseName = `${selectedPen.mac.replaceAll(":", "_")}_${currentPage.key}`
    triggerJsonDownload(rawPayload, `${baseName}_strokes_raw.json`)
    triggerJsonDownload(parsedPayload, `${baseName}_strokes_parsed.json`)
  }

  useEffect(() => {
    const canvas = document.getElementById("strokeCanvas") as HTMLCanvasElement | null
    if (!canvas) return
    drawPageToCanvas(canvas, currentPage)
  }, [currentPage])

  return (
    <main className="app">
      <header className="topBar">
        <h1>Mar25 Stroke Reading</h1>
        <div className="topActions">
          <button className="button" onClick={handleReloadPens}>펜 목록 새로고침</button>
          <label className="toggleControl">
            <input
              type="checkbox"
              checked={isNeoStudioWantedOn}
              onChange={e => void handleToggleNeoStudio(e.target.checked)}
            />
            USB 연결용 윈도우즈 앱 ON
          </label>
          <span className={`runState ${isNeoStudioRunning === true ? "running" : "stopped"}`}>
            {isNeoStudioRunning === null ? "실행 상태 확인 중..." : isNeoStudioRunning ? "윈도우즈 앱 실행 중" : "윈도우즈 앱 미실행"}
          </span>
        </div>
      </header>

      <section className="content">
        <div className="leftPanel">
          <div className="sectionHeader">
            <h2>연결된 펜 전체 목록</h2>
            <span>{isConnecting ? "연결 중..." : `${devices.length}개`}</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>펜 ID</th>
                <th>MAC</th>
                <th>배터리</th>
                
              </tr>
            </thead>
            <tbody>
              {devices.map(device => (
                <tr
                  key={device.mac}
                  className={selectedMac === device.mac ? "selectedRow" : ""}
                  onClick={() => void handleSelectPen(device.mac)}
                >
                  <td>{device.name || "-"}</td>
                  <td>{device.mac}</td>
                  <td>{device.batteryRemain}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          {devices.length === 0 ? (
            <p className="hint">연결된 펜이 없습니다. 크래들을 연결하고 새로고침해 주세요.</p>
          ) : null}
        </div>

        <div className="rightPanel">
          <div className="sectionHeader">
            <h2>페이지 렌더 결과</h2>
            {selectedPen ? <span>{selectedPen.mac}</span> : <span>선택된 펜 없음</span>}
          </div>

          {selectedPen ? (
            <>
              <div className="pageActions">
                <button
                  className="button"
                  onClick={() => setCurrentPageIndex(prev => Math.max(0, prev - 1))}
                  disabled={currentPageIndex <= 0}
                >
                  이전 페이지
                </button>
                <span>{pages.length > 0 ? `${currentPageIndex + 1} / ${pages.length}` : "0 / 0"}</span>
                <button
                  className="button"
                  onClick={() => setCurrentPageIndex(prev => Math.min(pages.length - 1, prev + 1))}
                  disabled={pages.length === 0 || currentPageIndex >= pages.length - 1}
                >
                  다음 페이지
                </button>
                <button
                  className="button primary"
                  onClick={exportCurrentPageJson}
                  disabled={!currentPage}
                >
                  현재 페이지 Export (raw + parsed)
                </button>
              </div>

              <canvas id="strokeCanvas" width={880} height={560} />
            </>
          ) : (
            <p className="hint">왼쪽 목록에서 펜을 선택하면 페이지별 렌더 결과를 확인할 수 있습니다.</p>
          )}

          {loadingStrokes ? <p className="hint">스트로크 읽는 중...</p> : null}
        </div>
      </section>

      {errorMessage ? <p className="error">{errorMessage}</p> : null}
    </main>
  )
}

export default App
