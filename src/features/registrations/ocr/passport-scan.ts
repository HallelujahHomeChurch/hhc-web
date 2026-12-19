import { drawBand } from './passport-band'
import { createWorker, OEM, PSM } from 'tesseract.js'
import { readTD3 } from './passport-mrz'

// Use same-origin static resources, without device storage or external downloads.
export async function scanPassport(file: File, signal: AbortSignal) {
  signal.throwIfAborted()
  const assets = new URL('/assets/passport-ocr-7-2.0.6', window.location.origin).href
  const canvas = document.createElement('canvas')
  const worker = await createWorker('mrz',OEM.LSTM_ONLY,{
    langPath: assets,
    workerPath: assets+'/worker.min.js', workerBlobURL:false, corePath: assets+'/core.wasm.js', cacheMethod:'none', errorHandler:()=>{},
  })
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    void worker.terminate().catch(() => {})
  }
  let image: ImageBitmap | undefined
  try {
    signal.throwIfAborted()
    signal.addEventListener('abort',stop,{once:true})
    await worker.setParameters({tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<', tessedit_pageseg_mode:PSM.SINGLE_BLOCK})
    signal.throwIfAborted()
    image = await createImageBitmap(file)
    signal.throwIfAborted()
    const ctx = canvas.getContext('2d',{alpha:false})
    if (!ctx) return
    if (image.height > 4*image.width || image.width > 4*image.height) return
    if (drawBand(image,ctx)) {
      const result = await worker.recognize(canvas)
      signal.throwIfAborted()
      const parsed = readTD3(result.data.text)
      if (parsed) return parsed
      // A different glyph size helps with thin strokes after rotation.
      const scaled = document.createElement('canvas')
      scaled.width = Math.round(canvas.width * 0.75)
      scaled.height = Math.round(canvas.height * 0.75)
      const target = scaled.getContext('2d')
      if (target) {
        target.drawImage(canvas,0,0,scaled.width,scaled.height)
        const retry = await worker.recognize(scaled)
        signal.throwIfAborted()
        const reading = readTD3(retry.data.text)
        if (reading) return reading
      }
    }
    // Retain the original fixed crops for low contrast or cluttered pages.
    for (const [fraction,width] of [[0.27,1800],[0.32,1350],[0.42,2050]]) {
      const height = Math.round(image.height*fraction)
      canvas.width = Math.min(image.width*2,width)
      canvas.height = Math.round(height*canvas.width/image.width)
      ctx.filter = 'grayscale(1) contrast(160%)'
      ctx.drawImage(image,0,image.height-height,image.width,height,0,0,canvas.width,canvas.height)
      const result = await worker.recognize(canvas)
      signal.throwIfAborted()
      const parsed = readTD3(result.data.text)
      if (parsed) return parsed
    }
  } finally {
    image?.close()
    canvas.width = canvas.height = 0
    signal.removeEventListener('abort',stop)
    stop()
  }
}
