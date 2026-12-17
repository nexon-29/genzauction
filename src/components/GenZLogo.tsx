import React from 'react';

export const OFFICIAL_APP_LOGO_URL = '/assets/aistudio/IMG-20261215-WA0134_3bb6ff4e.jpg';

interface GenZLogoProps {
  size?: number;
  className?: string;
}

export const GenZLogo: React.FC<GenZLogoProps> = ({size = 44, className = ''}) => {
  return (
    <img
      src={OFFICIAL_APP_LOGO_URL}
      alt="GENERATION Z ESPORTS"
      width={size}
      height={size}
      style={{width: size, height: size}}
      className={`shrink-0 rounded-xl object-cover border border-[#E11D2E]/50 bg-[#09090B] ${className}`}
    />
  );
};
