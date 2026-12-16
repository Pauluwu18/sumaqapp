import React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { OperarioApp } from './OperarioApp';

createRoot(document.getElementById('root')!).render(<OperarioApp />);
