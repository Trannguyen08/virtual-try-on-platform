import React, { useRef } from 'react';

interface OtpCodeInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
}

export const OtpCodeInput: React.FC<OtpCodeInputProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, idx) => value[idx] || '');

  const setDigit = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      const next = digits.slice();
      next[index] = '';
      onChange(next.join(''));
      return;
    }

    if (clean.length > 1) {
      const pasted = clean.slice(0, 6);
      onChange(pasted);
      const focusIdx = Math.min(5, pasted.length - 1);
      inputsRef.current[focusIdx]?.focus();
      return;
    }

    const next = digits.slice();
    next[index] = clean;
    onChange(next.join(''));
    if (index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputsRef.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  return (
    <div className="vfit-otp-grid" role="group" aria-label="Mã OTP 6 chữ số">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            inputsRef.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          className="vfit-otp-box"
          value={digit}
          disabled={disabled}
          aria-label={`Chữ số OTP thứ ${index + 1}`}
          data-testid={`otp-digit-${index}`}
          onChange={(e) => setDigit(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={(e) => {
            e.preventDefault();
            const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
            if (text) {
              onChange(text);
              inputsRef.current[Math.min(5, text.length - 1)]?.focus();
            }
          }}
        />
      ))}
    </div>
  );
};
