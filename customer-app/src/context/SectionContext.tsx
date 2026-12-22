import React, { createContext, useContext } from 'react';
import type { Section } from '../api/section';

const SectionContext = createContext<Section>('food');

/** Screens inside use this section's cart, API filter and wording. */
export const SectionProvider: React.FC<{ section: Section; children: React.ReactNode }> = ({ section, children }) => (
  <SectionContext.Provider value={section}>{children}</SectionContext.Provider>
);

export const useSection = () => useContext(SectionContext);
