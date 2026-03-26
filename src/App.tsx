import { useEffect, useMemo, useState } from "react"
import "./App.css"
import { NativeMethods } from "./services/websocket/NativeMethods"
import type { INcodeRange, IPageSOBP, IUSBConnectedPen, RawDot, RawStroke, StrokesBySobpDto } from "./services/websocket/IUSBConnectedPen"

type PageEntry = {
  key: string
  sobp: IPageSOBP
  strokes: RawStroke[]
}

const DEFAULT_RANGE: INcodeRange = {
  start: { section: 3, owner: 27, book: 1000, page: 1 },
  end: { section: 3, owner: 27, book: 1000, page: 120 },
}

const DEFAULT_ASSIGNED_BOOK: IPageSOBP = { section: 3, owner: 27, book: 1000, page: 0 }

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
  const [range, setRange] = useState<INcodeRange>(DEFAULT_RANGE)
  const [assignedBook, setAssignedBook] = useState<IPageSOBP>(DEFAULT_ASSIGNED_BOOK)

  const currentPage = pages[currentPageIndex] ?? null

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

    const exportPayload = {
      selectedPen,
      range,
      assignedBook,
      page: currentPage,
      exportedAt: new Date().toISOString(),
    }
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = `${selectedPen.mac}_${currentPage.key}.json`
    anchor.click()
    URL.revokeObjectURL(url)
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
        </div>
      </header>

      <section className="rangePanel">
        <h2>Read 설정</h2>
        <div className="rangeGrid">
          <label>
            start.page
            <input
              type="number"
              value={range.start.page}
              onChange={e => setRange(prev => ({ ...prev, start: { ...prev.start, page: Number(e.target.value) } }))}
            />
          </label>
          <label>
            end.page
            <input
              type="number"
              value={range.end.page}
              onChange={e => setRange(prev => ({ ...prev, end: { ...prev.end, page: Number(e.target.value) } }))}
            />
          </label>
          <label>
            assigned.book
            <input
              type="number"
              value={assignedBook.book}
              onChange={e => setAssignedBook(prev => ({ ...prev, book: Number(e.target.value) }))}
            />
          </label>
        </div>
      </section>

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
                <th>펌웨어</th>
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
                  <td>{device.firmwareVersion}{device.newerFirmware ? " (업데이트 필요)" : ""}</td>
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
                  현재 페이지 Export to JSON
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
