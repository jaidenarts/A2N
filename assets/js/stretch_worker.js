import {stretchChannels} from "./a2n/time_stretch.js"

self.onmessage = ({data}) => {
  const result = stretchChannels(data.channels, data.sampleRate, data.rate)
  self.postMessage(result, result.map(channel => channel.buffer))
}
