# Sounds

`notification.mp3`: the sound a desktop/web tab plays for a message that
notifies you (PCORE-846, `lib/utils/notificationSound.ts`).

- Source: original, made for Parletto. Two sine notes (A5 880 Hz, then E6
  1318.5 Hz 120 ms later) with an exponential decay, 0.72 s, mono 64 kb/s,
  about 6.5 KB. No samples from anywhere else.
- License: [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/),
  public domain dedication. The file's ID3 comment says the same.
- Recreate it with:

```sh
ffmpeg -f lavfi -i "sine=frequency=880:sample_rate=44100:duration=0.5" \
  -f lavfi -i "sine=frequency=1318.5:sample_rate=44100:duration=0.6" \
  -filter_complex "[0]volume='2.6*exp(-7*t)':eval=frame,afade=t=in:d=0.004[a];[1]volume='2.2*exp(-6*t)':eval=frame,afade=t=in:d=0.004,adelay=120[b];[a][b]amix=inputs=2:normalize=0,afade=t=out:st=0.6:d=0.12" \
  -ac 1 -c:a libmp3lame -b:a 64k \
  -metadata title="Parletto notification chime" \
  -metadata comment="Original two-note sine chime (A5, E6) synthesized with ffmpeg for Parletto. CC0 1.0 public domain dedication." \
  public/sounds/notification.mp3
```
