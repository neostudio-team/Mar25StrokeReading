export interface IPageSOBP {
  section: number
  owner: number
  book: number
  page: number
}

export interface INcodeRange {
  start: IPageSOBP
  end: IPageSOBP
}

export interface IUSBConnectedPen {
  name: string
  mac: string
  firmwareVersion: string
  batteryRemain: number
  newerFirmware?: string
}

export interface RawDot {
  x?: number
  y?: number
  X?: number
  Y?: number
}

export interface RawStroke {
  dotArray?: RawDot[]
  DotArray?: RawDot[]
  [key: string]: unknown
}

export interface StrokesBySobpDto {
  Sobp?: IPageSOBP
  sobp?: IPageSOBP
  Strokes?: RawStroke[]
  strokes?: RawStroke[]
}

export interface ReadOfflineStrokesResponse {
  Success?: boolean
  success?: boolean
  Error?: string
  error?: string
  Items?: StrokesBySobpDto[]
  items?: StrokesBySobpDto[]
  StudentCodeItems?: StrokesBySobpDto[]
  studentCodeItems?: StrokesBySobpDto[]
  FileNames?: string[]
  fileNames?: string[]
}
