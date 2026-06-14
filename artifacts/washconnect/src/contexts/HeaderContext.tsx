import { createContext, useContext, useState, ReactNode } from 'react';

interface HeaderContextType {
  title: string;
  breadcrumb: string;
  setTitle: (title: string) => void;
  setBreadcrumb: (breadcrumb: string) => void;
}

const HeaderContext = createContext<HeaderContextType | undefined>(undefined);

export function HeaderProvider({ children }: { children: ReactNode }) {
  const [title, setTitle] = useState('');
  const [breadcrumb, setBreadcrumb] = useState('');

  return (
    <HeaderContext.Provider value={{ title, breadcrumb, setTitle, setBreadcrumb }}>
      {children}
    </HeaderContext.Provider>
  );
}

export function useHeader() {
  const context = useContext(HeaderContext);
  if (!context) {
    throw new Error('useHeader must be used within a HeaderProvider');
  }
  return context;
}
