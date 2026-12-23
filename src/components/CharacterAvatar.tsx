import { useState } from 'react';
import { CHARACTER_ASSETS, type CharacterEmotion } from '../types/lesson';
import type { SpeakerName, VisemeState } from '../lib/mouthRig';

interface CharacterAvatarProps {
  speaker: SpeakerName;
  emotion?: CharacterEmotion;
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'stage';
  blend?: boolean;
  speaking?: boolean;
  viseme?: VisemeState;
  /** Normalized audio loudness (0..1) for subtle lively motion without obscuring the face */
  energy?: number;
}

const SIZE_CLASSES: Record<NonNullable<CharacterAvatarProps['size']>, string> = {
  sm: 'w-11 h-11',
  md: 'w-16 h-16',
  lg: 'w-28 h-32',
  stage: 'w-36 h-44 sm:w-44 sm:h-52 lg:w-52 lg:h-60',
};

function getCharacterImage(speaker: SpeakerName): string {
  if (speaker === 'Chiku') return CHARACTER_ASSETS.chiku.main;
  if (speaker === 'Anaya') return CHARACTER_ASSETS.anaya.main;
  return CHARACTER_ASSETS.ajji.main;
}

export function CharacterAvatar({
  speaker,
  emotion = 'happy',
  className = '',
  size = 'md',
  speaking = false,
  energy = 0,
}: CharacterAvatarProps) {
  const [failed, setFailed] = useState(false);
  const src = getCharacterImage(speaker);

  if (failed) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} rounded-xl bg-[#EAF6F7] border border-[#E2E6EC] flex items-center justify-center text-[#0F1D36] font-display font-semibold ${className}`}
        aria-label={speaker}
      >
        {speaker}
      </div>
    );
  }

  // Expressive audio-reactive bounce & scale pulse — NEVER covers or overrides the mascot face
  const liftPx = speaking ? -Math.min(7, energy * 7) : 0;
  const scale = speaking ? 1 + Math.min(0.032, energy * 0.032) : 1;

  return (
    <div
      className={`relative ${SIZE_CLASSES[size]} select-none flex items-end justify-center ${
        !speaking && size === 'stage' ? 'animate-mascot-float' : ''
      } ${className}`}
      style={
        speaking
          ? {
              transform: `translateY(${liftPx.toFixed(2)}px) scale(${scale.toFixed(3)})`,
              transition: 'transform 75ms ease-out',
            }
          : undefined
      }
    >
      {/* Subtle warm halo behind the speaking actor so they stay clearly framed */}
      {speaking && (
        <div
          className="absolute inset-x-3 bottom-2 top-6 rounded-full bg-[#0B8A94]/18 blur-xl pointer-events-none"
          style={{ opacity: Math.min(0.85, 0.25 + energy * 0.6) }}
          aria-hidden="true"
        />
      )}
      <img
        src={src}
        alt={`${speaker} ${emotion}`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="relative z-10 w-full h-full object-contain object-bottom pointer-events-none drop-shadow-[0_6px_14px_rgba(15,29,54,0.22)]"
      />
    </div>
  );
}
