import React from 'react';
import { MotionConfig } from 'framer-motion';
import FloatingNavbar from '../components/homepage/FloatingNavbar';
import SceneFourSignatureSeating from '../components/homepage/SceneFourSignatureSeating';
import SceneOneEntrance from '../components/homepage/SceneOneEntrance';
import SceneSixInvitation from '../components/homepage/SceneSixInvitation';
import SceneThreeUnfolds from '../components/homepage/SceneThreeUnfolds';
import SceneTwoWalkthrough from '../components/homepage/SceneTwoWalkthrough';
import { useMotionPreference } from '../hooks/useMotionPreference';

export default function HomePage() {
  const { osReduced } = useMotionPreference();
  const animationsActive = !osReduced;

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#F8F5ED] text-[#10291F] overflow-x-clip">
        <FloatingNavbar />

        <main>
          <SceneOneEntrance animationsActive={animationsActive} />
          <SceneTwoWalkthrough animationsActive={animationsActive} />
          <SceneThreeUnfolds animationsActive={animationsActive} />
          <SceneFourSignatureSeating animationsActive={animationsActive} />
          <SceneSixInvitation animationsActive={animationsActive} />
        </main>
      </div>
    </MotionConfig>
  );
}
