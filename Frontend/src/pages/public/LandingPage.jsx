import React from 'react';
import HeroSection from '../../components/landing/HeroSection';
import SocialProof from '../../components/landing/SocialProof';
import FeaturesGrid from '../../components/landing/FeaturesGrid';
import ProductPreview from '../../components/landing/ProductPreview';
import HowItWorks from '../../components/landing/HowItWorks';
import BenefitsGrid from '../../components/landing/BenefitsGrid';
import Testimonials from '../../components/landing/Testimonials';
import PricingSection from '../../components/landing/PricingSection';
import FaqSection from '../../components/landing/FaqSection';
import CtaSection from '../../components/landing/CtaSection';

export default function LandingPage() {
  return (
    <div className="flex flex-col w-full overflow-hidden">
      <HeroSection />
      <SocialProof />
      <FeaturesGrid />
      <ProductPreview />
      <HowItWorks />
      <BenefitsGrid />
      <Testimonials />
      <PricingSection />
      <FaqSection />
      <CtaSection />
    </div>
  );
}
