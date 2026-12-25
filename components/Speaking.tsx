import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Volume2 } from 'lucide-react';

type Props = { example: string; voice?: string; onPractice: () => void };

export default function Speaking({ example, voice, onPractice }: Props) {
  const [text, setText] = useState(example || 'A cool breeze blew in from the sea.');
  const [state, setState] = useState<'idle' | 'waiting' | 'recording'>('idle');
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [rate, setRate] = useState(1);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const recorder = useRef<MediaRecorder>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    function stop() {
      const rec = recorder.current;
      if (rec?.state === 'recording') rec.stop();
      rec?.stream.getTracks().forEach((track) => track.stop());
      window.speechSynthesis?.cancel();
    }
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      mounted.current = false;
      stop();
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  function listen() {
    if (!window.speechSynthesis) {
      setNote('当前浏览器不支持朗读');
      return;
    }
    audio.current?.pause();
    window.speechSynthesis.cancel();
    if (playing) {
      setPlaying(false);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = rate;
    utterance.voice = window.speechSynthesis.getVoices().find((v) => v.voiceURI === voice) || null;
    utterance.onend = () => setPlaying(false);
    utterance.onerror = (e) => {
      setPlaying(false);
      if (e.error !== 'canceled' && e.error !== 'interrupted') setNote('示范音暂时无法播放');
    };
    window.speechSynthesis.speak(utterance);
    setPlaying(true);
  }

  async function record() {
    if (state === 'recording') {
      recorder.current.stop();
      setState('waiting');
      return;
    }
    setNote('');
    window.speechSynthesis?.cancel();
    setPlaying(false);
    audio.current?.pause();
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setNote('请在支持录音的浏览器中使用 HTTPS 或本机地址访问。');
      return;
    }
    let stream: MediaStream;
    const release = () => stream?.getTracks().forEach((t) => t.stop());
    try {
      setState('waiting');
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current || document.hidden) {
        release();
        setState('idle');
        return;
      }
      const rec = new MediaRecorder(stream);
      recorder.current = rec;
      const chunks: Blob[] = [];
      rec.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      rec.onerror = () => {
        release();
        setState('idle');
        setNote('录音失败，请重试');
      };
      rec.onstop = () => {
        release();
        if (!mounted.current) return;
        setState('idle');
        if (!chunks.length) {
          setNote('没有录到声音，请重试');
          return;
        }
        setUrl(URL.createObjectURL(new Blob(chunks, { type: rec.mimeType })));
        onPractice();
      };
      rec.start();
      setState('recording');
    } catch {
      release();
      setNote('无法开始录音，请检查麦克风和浏览器权限。');
      setState('idle');
    }
  }

  return (
    <section>
      <div className="section-title">
        <h1>跟读练习</h1>
        <span>本机录音</span>
      </div>
      <div className="panel">
        <label>
          练习句子
          <textarea
            rows={4}
            lang="en"
            value={text}
            disabled={state !== 'idle'}
            onChange={(e) => {
              setText(e.target.value);
              setUrl('');
              window.speechSynthesis?.cancel();
              setPlaying(false);
            }}
          />
        </label>
        <div className="controls">
          <button className="plain" disabled={state !== 'idle' || !text.trim()} onClick={listen}>
            <Volume2 size={17} /> {playing ? '停止' : '听示范'}
          </button>
          <button
            className="plain"
            disabled={state !== 'idle' || playing}
            onClick={() => setRate(rate === 1 ? 0.8 : rate === 0.8 ? 0.6 : 1)}
          >
            语速 {rate}×
          </button>
        </div>
        <p className="notes">点下方按钮才会使用麦克风。录音可回放，离开本页后清除。</p>
        <button className="primary" disabled={state === 'waiting' || !text.trim()} onClick={record}>
          {state === 'recording' ? (
            <>
              <Square size={19} />
              停止录音
            </>
          ) : (
            <>
              <Mic size={19} />
              {state === 'waiting' ? '请稍候' : url ? '重新录音' : '开始跟读'}
            </>
          )}
        </button>
        {note && (
          <p role="status" className="notes">
            {note}
          </p>
        )}
        {url && state === 'idle' && (
          <audio
            ref={audio}
            src={url}
            controls
            onPlay={() => {
              window.speechSynthesis?.cancel();
              setPlaying(false);
            }}
          />
        )}
      </div>
      <div className="panel">
        <b>情境对话</b>
        <p className="notes">AI 对话与发音评分暂未开放。你可以播放示范音，再和自己的录音对比。</p>
      </div>
    </section>
  );
}
