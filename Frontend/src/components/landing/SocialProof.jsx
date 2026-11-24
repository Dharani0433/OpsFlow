import React from 'react';

export default function SocialProof() {
  const logos = [
    'SYNAPSE LABS',
    'CLOUDVERTEX',
    'NEXUSDYNAMICS',
    'HYPERSCALE',
    'VECTORFLOW',
    'ORBITAL.AI',
  ];

  return (
    <section className="w-full bg-surface-container-low py-space-lg">
      <div className="max-w-7xl mx-auto px-margin flex flex-col items-center gap-space-md">
        <h2 className="font-label-sm text-label-sm uppercase tracking-wider text-outline text-center">
          Everything your team needs, in one workspace
        </h2>
        <div className="w-full flex flex-wrap items-center justify-center gap-space-lg md:gap-14 opacity-75 grayscale hover:grayscale-0 transition-all duration-300">
          {logos.map((logo, index) => (
            <span
              key={index}
              className="font-headline-sm text-headline-sm tracking-widest text-on-surface-variant font-bold"
            >
              {logo}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
