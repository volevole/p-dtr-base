import { useEffect, useRef } from 'react';

/**
 * Закрывает модалку по Escape.
 * @param {Function} onClose - колбэк закрытия
 * @param {boolean} isOpen - хук активен, только пока модалка открыта
 */
export default function useEscClose(onClose, isOpen = true) {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);
}
