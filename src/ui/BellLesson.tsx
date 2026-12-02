import {useEffect, useRef, useState} from 'react';
import {bellPeriod, bellScore, bellTone, type BellBeat} from '../data/bellScore';
import {runtime} from '../game/Runtime';

const gestures: Record<BellBeat, string> = {
  outer: '外钟。弦生敲了一下碗沿，低声嗡了起来。',
  inner: '内钟。他拿笔杆轻点碗底，声音又高又短。',
  rest: '他的手指扣住碗沿。这一拍，屋里静了。',
  tail: '尾钟。他松开手，又敲了一下碗沿。'
};

export function BellLesson(){
  const [line, setLine] = useState('');
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);
  function listen(){
    cancel.current?.();
    const instrument = runtime.sceneBridge?.bellLesson?.();
    const timers: number[] = [];
    cancel.current = () => {
      timers.forEach(id => window.clearTimeout(id));
      instrument?.stop();
    };
    bellScore.forEach((beat, i) => {
      const strike = () => {
        setLine(gestures[beat]);
        const tone = bellTone(beat);
        if(tone)instrument?.ring(tone);
      };
      if(i === 0)strike();
      else timers.push(window.setTimeout(strike, i * bellPeriod * 1000));
    });
  }
  return <div className="bell-lesson">
    <button type="button" onClick={listen}>{line ? '再听一遍钟谱' : '听弦生敲一遍钟谱'}</button>
    <p role="status">{line}</p>
  </div>;
}
