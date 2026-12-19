import React from 'react';
import type { DemoGuest as Guest } from '../types';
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
        {/* Ground shadow */}
        <ellipse
          cx="24"
          cy={pose === 'standing' ? 43.2 : 40.5}
          rx={pose === 'standing' ? 8.5 : 11.5}
          ry="2.6"
          fill="#10291F"
          opacity="0.16"
        />

        {pose === 'standing' ? (
          <>
            {/* Legs with shoes */}
            <rect x="19" y="30.5" width="3.8" height="10.5" rx="1.9" fill="#353E38" />
            <ellipse cx="20.9" cy="41.4" rx="2.6" ry="1.3" fill="#232925" />
            <rect x="25.2" y="30.5" width="3.8" height="10.5" rx="1.9" fill="#353E38" />
            <ellipse cx="27.1" cy="41.4" rx="2.6" ry="1.3" fill="#232925" />
            {/* Neck */}
            <rect x="22.1" y="15.4" width="3.8" height="3.2" rx="1.5" fill={app.skin} />
            {/* Tailored festive torso */}
            <path
              d="M15.2 22C15.2 18.6 18.4 17 24 17C29.6 17 32.8 18.6 32.8 22L31.6 32.8H16.4L15.2 22Z"
              fill={app.outfitPrimary}
            />
            {/* Collar / neckline */}
            <path d="M21 17.2L24 20.4L27 17.2" stroke={app.outfitAccent} strokeWidth="1.5" strokeLinecap="round" />
            {app.hasStole && (
              <path
                d="M18.2 17.8L22.5 31.8H19.4L16.3 20.4Z"
                fill={app.outfitAccent}
                opacity="0.94"
              />
            )}
            {/* Arms */}
            <path
              d="M15.6 20.2L12.8 28.4"
              stroke={app.outfitPrimary}
              strokeWidth="3.3"
              strokeLinecap="round"
            />
            <path
              d="M32.4 20.2L35.2 28.4"
              stroke={app.outfitPrimary}
              strokeWidth="3.3"
              strokeLinecap="round"
            />
            <circle cx="12.8" cy="29" r="1.8" fill={app.skin} />
            <circle cx="35.2" cy="29" r="1.8" fill={app.skin} />
          </>
        ) : (
          <>
            {/* Seated lap & knees */}
            <rect x="15.5" y="29.5" width="17" height="6.8" rx="3.4" fill="#353E38" />
            <ellipse cx="18.2" cy="37.2" rx="2.3" ry="1.2" fill="#232925" />
            <ellipse cx="29.8" cy="37.2" rx="2.3" ry="1.2" fill="#232925" />
            {/* Neck */}
            <rect x="22.1" y="15.2" width="3.8" height="3.2" rx="1.5" fill={app.skin} />
            {/* Seated Torso */}
            <path
              d="M15.8 21C15.8 18 18.8 16.6 24 16.6C29.2 16.6 32.2 18 32.2 21L31.2 31H16.8L15.8 21Z"
              fill={app.outfitPrimary}
            />
            <path d="M21 16.8L24 20L27 16.8" stroke={app.outfitAccent} strokeWidth="1.5" strokeLinecap="round" />
            {app.hasStole && (
              <path
                d="M18.8 17.4L22.6 29.8H19.8L17.1 19.6Z"
                fill={app.outfitAccent}
                opacity="0.94"
              />
            )}
            <circle cx="18.2" cy="30.2" r="1.8" fill={app.skin} />
            <circle cx="29.8" cy="30.2" r="1.8" fill={app.skin} />
          </>
        )}

        {/* Hair Back */}
        {app.hairStyle === 'bun' && <circle cx="24" cy="7.1" r="3.5" fill={app.hairColor} />}
        {app.hairStyle === 'wavy' && (
          <path
            d="M16.8 13C16.8 8.3 19.8 5.8 24 5.8C28.2 5.8 31.2 8.3 31.2 13V17.4H16.8V13Z"
            fill={app.hairColor}
          />
        )}

        {/* Ears & Head */}
        <circle cx="18.2" cy="12.2" r="1.3" fill={app.skin} />
        <circle cx="29.8" cy="12.2" r="1.3" fill={app.skin} />
        <circle cx="24" cy="11.8" r="5.6" fill={app.skin} />

        {/* Hair Top */}
        {app.hairStyle === 'parted' ? (
          <path
            d="M18.2 11.6C18.4 7.6 21 5.8 24 5.8C27 5.8 29.6 7.6 29.8 11.6C27.8 9 25.5 8.6 23.4 9.3C21.5 9.9 19.8 10 18.2 11.6Z"
            fill={app.hairColor}
          />
        ) : (
          <path
            d="M18.3 11.2C18.6 7.8 21 6 24 6C27 6 29.4 7.8 29.7 11.2C27.9 9.3 25.9 9 24 9C22.1 9 20.1 9.3 18.3 11.2Z"
            fill={app.hairColor}
          />
        )}

        {/* Eyes & gentle warm smile */}
        <circle cx="22.1" cy="11.9" r="0.7" fill="#1E2421" />
        <circle cx="25.9" cy="11.9" r="0.7" fill="#1E2421" />
        <path
          d="M22.4 14.1C23.2 14.8 24.8 14.8 25.6 14.1"
          stroke="#9E624D"
          strokeWidth="0.9"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}
