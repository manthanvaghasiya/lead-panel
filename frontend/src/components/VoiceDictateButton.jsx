import { useState, useEffect, useRef } from 'react';
import { Mic, Square } from 'lucide-react';

const VOICE_LANG_STORAGE_KEY = 'webiox_voice_lang_v1';

const getSpeechRecognitionCtor = () => {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
};

export default function VoiceDictateButton({
  currentText = '',
  onChangeText,
  onStopWithText,
  compact = false,
  className = '',
}) {
  const [isListening, setIsListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState(() => {
    try {
      const saved = localStorage.getItem(VOICE_LANG_STORAGE_KEY);
      return saved === 'gu-IN' ? 'gu-IN' : 'en-IN';
    } catch {
      return 'en-IN';
    }
  });
  const recognitionRef = useRef(null);
  const baseTextRef = useRef('');
  const finalChunkRef = useRef('');
  const latestFullTextRef = useRef('');
  const onChangeRef = useRef(onChangeText);
  const onStopRef = useRef(onStopWithText);

  useEffect(() => {
    onChangeRef.current = onChangeText;
  }, [onChangeText]);

  useEffect(() => {
    onStopRef.current = onStopWithText;
  }, [onStopWithText]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const toggleLanguage = (e) => {
    e.stopPropagation();
    const next = voiceLang === 'en-IN' ? 'gu-IN' : 'en-IN';
    setVoiceLang(next);
    try {
      localStorage.setItem(VOICE_LANG_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
    }
  };

  const startListening = () => {
    const SpeechRec = getSpeechRecognitionCtor();
    if (!SpeechRec) {
      alert('Voice typing is not supported in this browser. Please open in Google Chrome or Edge.');
      return;
    }

    if (isListening) {
      stopListening();
      return;
    }

    const prefix = String(currentText || '').trim();
    baseTextRef.current = prefix;
    finalChunkRef.current = '';
    latestFullTextRef.current = prefix;

    try {
      const rec = new SpeechRec();
      rec.lang = voiceLang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        setIsListening(true);
      };

      rec.onresult = (event) => {
        let finalStr = '';
        let interimStr = '';
        for (let i = 0; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalStr += (finalStr ? ' ' : '') + piece.trim();
          } else {
            interimStr += (interimStr ? ' ' : '') + piece.trim();
          }
        }
        finalChunkRef.current = finalStr;
        const spokenCombined = [finalStr, interimStr].filter(Boolean).join(' ').trim();
        const combined = [baseTextRef.current, spokenCombined].filter(Boolean).join(' ').trim();
        latestFullTextRef.current = combined;
        if (typeof onChangeRef.current === 'function') {
          onChangeRef.current(combined);
        }
      };

      rec.onerror = (event) => {
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          alert('Microphone access blocked. Allow Microphone permission in your browser/app settings.');
        } else if (event?.error && event.error !== 'no-speech' && event.error !== 'aborted') {
          console.warn('Speech recognition error:', event.error);
        }
        setIsListening(false);
        recognitionRef.current = null;
      };

      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
        const finalText = latestFullTextRef.current.trim();
        if (finalText && finalText !== baseTextRef.current && typeof onStopRef.current === 'function') {
          onStopRef.current(finalText);
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch (err) {
      console.error('Failed to start voice recognition:', err);
      setIsListening(false);
      recognitionRef.current = null;
      alert('Could not start microphone. Check browser mic permissions.');
    }
  };

  return (
    <div className={`inline-flex items-center gap-1 ${className}`}>
      <button
        type="button"
        onClick={startListening}
        title={isListening ? 'Tap to Stop Voice Typing' : 'Tap & Speak — auto-types your notes'}
        className={`inline-flex items-center gap-1 rounded-lg font-bold transition-all shadow-xs ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
        } ${
          isListening
            ? 'bg-rose-600 hover:bg-rose-700 text-white ring-2 ring-rose-300 animate-pulse'
            : 'bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
        }`}
      >
        {isListening ? (
          <>
            <Square size={compact ? 10 : 12} className="fill-white" />
            <span>Stop</span>
          </>
        ) : (
          <>
            <Mic size={compact ? 12 : 13} />
            <span>{compact ? 'Speak' : 'Mic Speak'}</span>
          </>
        )}
      </button>
      {!isListening && (
        <button
          type="button"
          onClick={toggleLanguage}
          title="Switch voice language: English/Hinglish (EN) or Gujarati (ગુજ)"
          className="px-1.5 py-1 rounded-md text-[10px] font-extrabold bg-white/80 hover:bg-white text-slate-600 border border-indigo-200/80 transition-colors"
        >
          {voiceLang === 'gu-IN' ? 'ગુજ' : 'EN'}
        </button>
      )}
    </div>
  );
}
