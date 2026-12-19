import { useState, useEffect } from 'react';

// 👈 Реактивный флаг мобильного экрана: обновляется при ресайзе/повороте
const useIsMobile = () => {
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return isMobile;
};

export default useIsMobile;
