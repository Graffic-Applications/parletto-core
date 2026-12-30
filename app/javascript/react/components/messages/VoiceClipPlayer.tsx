import React from "react";
import { Pause, Play } from "lucide-react";
import {
  WAVEFORM_BARS,
  decodeClip,
  formatClipTime,
} from "../../lib/utils/voiceClip";
import {
  formatAudioSpeed,
  nextAudioSpeed,
} from "../../lib/utils/audioSpeed";
import { useAudioSpeed } from "../../lib/hooks/useAudioSpeed";

interface VoiceClipPlayerProps {
  /** The attachment's authorized URL. */
  src: string;
  /** An audio file's name, for the controls' labels; a recording has none. */
  name?: string;
}

const FLAT_PEAKS = new Array<number>(WAVEFORM_BARS).fill(0);

/**
 * An audio attachment in a message: play/pause, elapsed / total time, and a
 * waveform to scrub along, which is a range input for the keyboard (arrow
 * keys step 5 s, Home and End). The waveform and the true duration come from
 * decoding the clip once (decodeClip); until then the bars are flat. The
 * speed button cycles 1× → 1.5× → 2×, kept on this device for every player
 * (useAudioSpeed), as Slack's voice clips.
 */
export const VoiceClipPlayer: React.FC<VoiceClipPlayerProps> = ({
  src,
  name,
}) => {
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [mediaDuration, setMediaDuration] = React.useState(0);
  const [decoded, setDecoded] = React.useState<{
    duration: number;
    peaks: number[];
  } | null>(null);
  const [playbackUrl, setPlaybackUrl] = React.useState(src);
  const [speed, setSpeed] = useAudioSpeed();

  // defaultPlaybackRate too: loading the decoded bytes' URL resets the rate
  // to it. Pitch stays (preservesPitch defaults to true).
  React.useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.defaultPlaybackRate = speed;
    audio.playbackRate = speed;
  }, [speed, playbackUrl]);

  React.useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    void decodeClip(src).then((clip) => {
      if (cancelled || !clip) return;
      // Plays from the downloaded bytes rather than fetching them again
      objectUrl =
        typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(clip.blob)
          : null;
      setDecoded({ duration: clip.duration, peaks: clip.peaks });
      // Unless playing already: changing the source would stop it
      const audio = audioRef.current;
      if (objectUrl && audio?.paused && !audio.currentTime) {
        setPlaybackUrl(objectUrl);
      }
    });
    return () => {
      cancelled = true;
      setPlaybackUrl(src);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  // MediaRecorder's WebM reports Infinity until played through
  const duration =
    decoded?.duration ||
    (Number.isFinite(mediaDuration) ? mediaDuration : 0);
  const peaks = decoded?.peaks ?? FLAT_PEAKS;
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const label = name ?? "voice clip";
  // To the nearest second, so a 0.9 s clip isn't "0:00"
  const total = formatClipTime(Math.round(duration));

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play()?.catch?.(() => setPlaying(false));
    } else {
      audio.pause();
    }
  };

  const seek = (seconds: number) => {
    const audio = audioRef.current;
    const time = Math.max(0, Math.min(duration || seconds, seconds));
    setCurrentTime(time);
    if (audio) audio.currentTime = time;
  };

  return (
    <div className="voice-clip-player not-prose" data-voice-clip-player>
      <audio
        ref={audioRef}
        src={playbackUrl}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) =>
          setMediaDuration(event.currentTarget.duration)
        }
        onDurationChange={(event) =>
          setMediaDuration(event.currentTarget.duration)
        }
      />
      <button
        type="button"
        onClick={togglePlay}
        className="voice-clip-player__play"
        aria-label={`${playing ? "Pause" : "Play"} ${label}`}
        data-voice-clip-play
      >
        {playing ? (
          <Pause className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Play className="w-4 h-4 translate-x-px" aria-hidden="true" />
        )}
      </button>
      <div className="voice-clip-player__wave">
        <div className="voice-clip-player__bars" aria-hidden="true">
          {peaks.map((peak, index) => (
            <span
              key={index}
              className={
                (index + 0.5) / peaks.length <= progress
                  ? "voice-clip-player__bar voice-clip-player__bar--played"
                  : "voice-clip-player__bar"
              }
              style={{ height: `${Math.max(12, Math.round(peak * 100))}%` }}
            />
          ))}
        </div>
        <input
          type="range"
          className="voice-clip-player__seek"
          min={0}
          max={duration > 0 ? duration : 0}
          step={0.1}
          value={Math.min(currentTime, duration)}
          disabled={duration <= 0}
          onChange={(event) => seek(Number(event.target.value))}
          onKeyDown={(event) => {
            // Arrow keys move 5 s, as in most players, not 0.1 s
            const step =
              event.key === "ArrowRight" || event.key === "ArrowUp"
                ? 5
                : event.key === "ArrowLeft" || event.key === "ArrowDown"
                  ? -5
                  : 0;
            if (step === 0) return;
            event.preventDefault();
            // From the audio's own time: keys repeat faster than renders
            seek((audioRef.current?.currentTime ?? currentTime) + step);
          }}
          aria-label={`Seek ${label}`}
          aria-valuetext={`${formatClipTime(currentTime)} of ${total}`}
          data-voice-clip-seek
        />
      </div>
      <span className="voice-clip-player__time" data-voice-clip-time>
        {playing || currentTime > 0
          ? `${formatClipTime(currentTime)} / ${total}`
          : total}
      </span>
      <button
        type="button"
        onClick={() => setSpeed(nextAudioSpeed(speed))}
        className="voice-clip-player__speed"
        aria-label={`Playback speed, ${formatAudioSpeed(speed)}`}
        title={`Playback speed, ${formatAudioSpeed(speed)}`}
        data-voice-clip-speed
      >
        {formatAudioSpeed(speed)}
      </button>
    </div>
  );
};
