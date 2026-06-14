/**
 * MathAnswerInput.jsx
 *
 * Wraps MathLive's <math-field> web component for student short-answer entry.
 *
 * Props:
 *   value        {string}   LaTeX string (controlled)
 *   onChange     {fn}       Called with new LaTeX string on every keystroke
 *   placeholder  {string}   Placeholder text shown when field is empty
 *   disabled     {boolean}  Disables input (e.g. after submission)
 *   onSubmit     {fn}       Called when student presses Enter
 *   autoFocus    {boolean}  Focus on mount
 */

import { useEffect, useRef, useState } from 'react';
import { InlineMath } from 'react-katex';

// Load MathLive lazily — safe for SSR / vitest environments.
// MathfieldElement registers itself automatically when imported.
let mathlivLoaded = false;
function ensureMathLive() {
  if (mathlivLoaded || typeof window === 'undefined') return;
  mathlivLoaded = true;
  import('mathlive').catch(() => {
    // MathLive not available — field degrades gracefully to plain text
  });
}

export default function MathAnswerInput({
  value = '',
  onChange,
  placeholder = 'Type your answer…',
  disabled = false,
  onSubmit,
  autoFocus = false,
}) {
  const fieldRef    = useRef(null);
  const [preview, setPreview] = useState(value);
  const [katexError, setKatexError] = useState(false);

  // Keep callbacks in refs so event listeners always call the latest version
  // without needing to be re-attached on every render (stale closure fix).
  const onChangeRef = useRef(onChange);
  const onSubmitRef = useRef(onSubmit);
  useEffect(() => { onChangeRef.current = onChange; });
  useEffect(() => { onSubmitRef.current = onSubmit; });

  // Load MathLive on first render
  useEffect(() => {
    ensureMathLive();
  }, []);

  // Wire up MathLive event listeners once the custom element is defined
  useEffect(() => {
    const el = fieldRef.current;
    if (!el) return;

    const setup = () => {
      // ── Keyboard policy ──────────────────────────────────────────────────
      // 'manual' = MathLive won't auto-show the keyboard on focus; the built-in
      // keyboard toggle button (and our focus handler) controls it instead.
      el.setAttribute('virtual-keyboard-policy', 'manual');

      // Remove the 3-line contextual dropdown — the virtual keyboard is enough
      el.menuItems = [];

      // Show the virtual keyboard when the field gains focus
      const showKB = () => {
        window.mathVirtualKeyboard?.show();
      };
      // Hide it when focus leaves the field
      const hideKB = () => {
        window.mathVirtualKeyboard?.hide();
      };

      el.addEventListener('focus', showKB);
      el.addEventListener('blur',  hideKB);

      // ── Dismiss keyboard on outside click ────────────────────────────────
      // Pointerdown fires before focus changes, so we can check whether the
      // click is inside the math field OR inside the floating keyboard panel.
      // If it's outside both, we hide the keyboard immediately.
      const handleOutsidePointer = (e) => {
        const kbEl =
          document.querySelector('math-virtual-keyboard') ??
          document.querySelector('.ML__keyboard') ??
          document.querySelector('[data-ml-keyboard]');
        const inField    = el.contains(e.target) || e.target === el;
        const inKeyboard = kbEl ? kbEl.contains(e.target) : false;
        if (!inField && !inKeyboard) {
          window.mathVirtualKeyboard?.hide();
        }
      };
      document.addEventListener('pointerdown', handleOutsidePointer, true);

      // ── Value sync ───────────────────────────────────────────────────────
      const handleInput = () => {
        const latex = el.getValue('latex-expanded') ?? el.value ?? '';
        setPreview(latex);
        setKatexError(false);
        onChangeRef.current?.(latex);  // always calls the latest onChange
      };
      el.addEventListener('input', handleInput);

      // ── Enter key → submit ───────────────────────────────────────────────
      const handleKeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSubmitRef.current?.();  // always calls the latest onSubmit
        }
      };
      el.addEventListener('keydown', handleKeydown);

      // ── Initial value ────────────────────────────────────────────────────
      if (value) {
        try { el.setValue(value, { silently: true }); } catch { /* not ready yet */ }
        setPreview(value);
      }

      if (autoFocus) el.focus();

      return () => {
        el.removeEventListener('focus',   showKB);
        el.removeEventListener('blur',    hideKB);
        el.removeEventListener('input',   handleInput);
        el.removeEventListener('keydown', handleKeydown);
        document.removeEventListener('pointerdown', handleOutsidePointer, true);
      };
    };

    // Custom element may already be defined (hot reload) or may need to wait
    if (customElements.get('math-field')) {
      return setup();
    } else {
      let cleanup;
      customElements.whenDefined('math-field').then(() => {
        cleanup = setup();
      });
      return () => cleanup?.();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external `value` prop changes into the field (e.g. on reset)
  useEffect(() => {
    const el = fieldRef.current;
    if (!el || typeof el.getValue !== 'function') return;
    const current = el.getValue('latex-expanded') ?? el.value ?? '';
    if (current !== value) {
      try { el.setValue(value ?? '', { silently: true }); } catch { /* not ready */ }
      setPreview(value ?? '');
    }
  }, [value]);

  // Sync disabled state
  useEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    el.disabled = disabled;
  }, [disabled]);

  return (
    <div className="flex flex-col gap-2 w-full">
      {/* ── Math field ──────────────────────────────────────────────────────── */}
      <div
        className={[
          'relative rounded-2xl border bg-white transition-shadow',
          disabled
            ? 'border-slate-200 opacity-60 cursor-not-allowed'
            : 'border-slate-200 focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-blue-500',
        ].join(' ')}
      >
        {/* Placeholder shown while field is empty */}
        {!preview && (
          <span className="pointer-events-none absolute inset-0 flex items-center px-4 text-slate-400 text-sm select-none">
            {placeholder}
          </span>
        )}

        <math-field
          ref={fieldRef}
          class="block w-full min-h-[3rem] px-4 py-3 text-lg outline-none bg-transparent"
          style={{
            '--hue': '212',
            '--selection-background-color-unfocused': 'rgba(59,130,246,0.12)',
            fontFamily: 'inherit',
          }}
        />
      </div>

      {/* ── Live KaTeX preview ───────────────────────────────────────────────── */}
      {preview && (
        <div className="px-1 text-slate-500 text-sm flex items-center gap-1.5">
          <span className="text-slate-400 text-xs font-medium uppercase tracking-wide">Preview:</span>
          <span className="text-slate-700">
            {!katexError ? (
              <InlineMath
                math={preview}
                renderError={() => {
                  setKatexError(true);
                  return <span className="text-slate-400 italic">{preview}</span>;
                }}
              />
            ) : (
              <span className="text-slate-400 italic font-mono text-xs">{preview}</span>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
