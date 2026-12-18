import React from 'react';
import type { Guest } from '../types';
import { getCharacterAppearance } from '../utils/characterAppearance';

export default function GuestCharacterSvg({
  guest,
  pose = 'seated',
  size = 44,
  className = '',
}: {
  guest: Guest;
  pose?: 'standing' | 'seated';
  size?: number;
  className?: string;
}) {
  const app = getCharacterAppearance(guest);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={className}
      aria-label={`${guest.name} (${pose})`}
    >
      <g transform={`translate(24, 24) scale(${app.isChildScale}) translate(-24, -24)`}>
        {/* Subtle ground shadow */}
        <ellipse
          cx="24"
          cy={pose === 'standing' ? 43 : 40}
          rx={pose === 'standing' ? 9 : 11}
          ry="2.6"
          fill="#10291F"
          opacity="0.14"
        />

        {pose === 'standing' ? (
          <>
            {/* Standing legs */}
            <rect x="19" y="31" width="3.8" height="11" rx="1.9" fill="#3C4640" />
            <rect x="25.2" y="31" width="3.8" height="11" rx="1.9" fill="#3C4640" />
            {/* Torso / Tunic */}
            <path
              d="M15.5 22C15.5 18.8 18.4 17 24 17C29.6 17 32.5 18.8 32.5 22L31.5 33H16.5L15.5 22Z"
              fill={app.outfitPrimary}
            />
            {app.hasStole && (
              <path
                d="M18.5 17.8L22.2 31.5H19.4L16.5 20.2Z"
                fill={app.outfitAccent}
                opacity="0.92"
              />
            )}
            {/* Arms at sides */}
            <path
              d="M15.6 20.5L13 28.5"
              stroke={app.outfitPrimary}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <path
              d="M32.4 20.5L35 28.5"
              stroke={app.outfitPrimary}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <circle cx="13" cy="29" r="1.7" fill={app.skin} />
            <circle cx="35" cy="29" r="1.7" fill={app.skin} />
          </>
        ) : (
          <>
            {/* Seated lap / crossed-or-bent posture */}
            <rect x="16" y="30" width="16" height="6.5" rx="3.2" fill="#3C4640" />
            {/* Seated torso (tucked slightly lower) */}
            <path
              d="M16 21C16 18.2 18.8 16.8 24 16.8C29.2 16.8 32 18.2 32 21L31.2 31.2H16.8L16 21Z"
              fill={app.outfitPrimary}
            />
            {app.hasStole && (
              <path
                d="M19 17.5L22.5 30H19.8L17.2 19.8Z"
                fill={app.outfitAccent}
                opacity="0.92"
              />
            )}
            {/* Hands resting forward */}
            <circle cx="18.2" cy="30.5" r="1.8" fill={app.skin} />
            <circle cx="29.8" cy="30.5" r="1.8" fill={app.skin} />
          </>
        )}

        {/* Hair Back (for wavy / bun) */}
        {app.hairStyle === 'bun' && (
          <circle cx="24" cy="7.2" r="3.4" fill={app.hairColor} />
        )}
        {app.hairStyle === 'wavy' && (
          <path
            d="M16.8 13C16.8 8.5 19.8 6 24 6C28.2 6 31.2 8.5 31.2 13V17.5H16.8V13Z"
            fill={app.hairColor}
          />
        )}

        {/* Head */}
        <circle cx="24" cy="12" r="5.6" fill={app.skin} />

        {/* Hair Top */}
        {app.hairStyle === 'short' && (
          <path
            d="M18.3 11.4C18.5 7.9 21 6.1 24 6.1C27 6.1 29.5 7.9 29.7 11.4C28.1 9.6 25.9 9.2 24 9.2C22.1 9.2 19.9 9.6 18.3 11.4Z"
            fill={app.hairColor}
          />
        )}
        {app.hairStyle === 'parted' && (
          <path
            d="M18.2 11.8C18.4 7.8 21 6 24 6C27 6 29.6 7.8 29.8 11.8C27.8 9.2 25.5 8.8 23.4 9.5C21.5 10.1 19.8 10.2 18.2 11.8Z"
            fill={app.hairColor}
          />
        )}
        {(app.hairStyle === 'bun' || app.hairStyle === 'wavy') && (
          <path
            d="M18.4 11.2C18.7 8 21.1 6.2 24 6.2C26.9 6.2 29.3 8 29.6 11.2C27.7 9.4 25.8 9 24 9C22.2 9 20.3 9.4 18.4 11.2Z"
            fill={app.hairColor}
          />
        )}

        {/* Friendly minimal eyes */}
        <circle cx="22.1" cy="12.2" r="0.7" fill="#1E2421" />
        <circle cx="25.9" cy="12.2" r="0.7" fill="#1E2421" />
      </g>
    </svg>
  );
}
