import type { Volume } from '../contracts/mind.ts'

// Only the coarse level leaves the analyser. Never create a recording or play input.
export async function sampleVolume(signal:AbortSignal,update:(level:number)=>void):Promise<Volume> {
  signal.throwIfAborted()
  const stream=await navigator.mediaDevices.getUserMedia({audio:true})
  let context:AudioContext|undefined
  let timer:ReturnType<typeof setInterval>|undefined
  const stop=()=>{
    clearInterval(timer)
    for (const track of stream.getTracks()) track.stop()
    void context?.close().catch(()=>{})
  }
  try {
    signal.throwIfAborted()
    context=new AudioContext()
    const analyser=context.createAnalyser()
    analyser.fftSize=1024
    context.createMediaStreamSource(stream).connect(analyser)
    const samples=new Float32Array(analyser.fftSize)
    return await new Promise<Volume>((resolve,reject)=>{
      const abort=()=>reject(Error('cancelled'))
      signal.addEventListener('abort',abort,{once:true})
      let count=0,total=0
      const deadline=performance.now()+3500
      timer=setInterval(()=>{
        if (!stream.active || context?.state!=='running' || performance.now()>deadline) {
          reject(Error('unavailable'))
          return
        }
        analyser.getFloatTimeDomainData(samples)
        let power=0
        for (const sample of samples) power+=sample*sample
        const level=Math.sqrt(power/samples.length)
        update(level)
        total+=level
        if (++count===30) {
          const mean=total/count
          resolve(mean<.025?'轻':mean<.1?'中':'响')
        }
      },100)
    })
  } finally {
    stop()
  }
}
