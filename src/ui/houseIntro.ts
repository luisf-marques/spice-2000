const intro = import.meta.env.VEYRA_INTRO
const seenKey = `spice.veyra.intro.${intro}.v1`
let seen = false

export function playVeyraIntro(replay: boolean, done: () => void) {
  if (!intro) return done()
  if (!replay && !seen) {
    try {
      seen = localStorage.getItem(seenKey) === 'true'
    } catch (error) {
      console.warn('Unable to restore intro preference',error)
    }
  }
  if (!replay && seen) return done()

  const dialog = document.querySelector<HTMLDialogElement>('#houseIntro')!
  const notice = document.getElementById('introError')!
  const video = document.createElement('video')
  const captions = document.createElement('track')
  const events = new AbortController()
  const {signal} = events
  const finish = (success: boolean) => {
    if (signal.aborted) return
    events.abort()
    video.pause()
    video.remove()
    video.removeAttribute('src')
    video.load()
    dialog.close()
    if (success && !seen) {
      seen = true
      try {
        localStorage.setItem(seenKey,'true')
      } catch (error) {
        console.warn('Intro preference applies to this session only',error)
      }
    }
    done()
    notice.hidden = success
  }
  const skip = () => finish(true)
  dialog.addEventListener('cancel',skip,{signal})
  dialog.querySelector('button')!.addEventListener('click',skip,{signal})
  video.addEventListener('ended',skip,{signal})
  video.addEventListener('error',() => finish(false),{signal})
  captions.addEventListener('error',() => finish(false),{signal})

  dialog.setAttribute('aria-label',intro === 'veyra-intro' ? 'House Veyra: The First Measure' : 'House Veyra: The Water Road')
  const base = `${import.meta.env.BASE_URL}video/${intro}`
  captions.kind = 'subtitles'
  captions.srclang = 'en'
  captions.label = 'English'
  captions.default = true
  captions.src = `${base}.en.vtt`
  video.append(captions)
  video.controls = true
  video.playsInline = true
  video.volume = document.querySelector<HTMLInputElement>('#volume')!.valueAsNumber/100
  video.muted = document.getElementById('mute')!.getAttribute('aria-pressed') === 'true'
  video.src = `${base}.mp4`
  dialog.prepend(video)
  dialog.showModal()
  void video.play().catch(error => {
    if (signal.aborted) return
    // Keep native playback controls available if the browser requires another gesture.
    if (error.name === 'NotAllowedError') video.focus()
    else finish(false)
  })
}
