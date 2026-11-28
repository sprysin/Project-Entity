
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/global.css';
import { isTauri } from '@tauri-apps/api/core';
import { initializeBrowserPreview, initializeStorage } from './desktop/storage';
import { initializeWindow } from './desktop/lifecycle';

/**
 * Entry point for the React application.
 * Finds the root element in the DOM and renders the App component.
 */
const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
async function start() {
  try {
    if (isTauri()) {
      await initializeWindow();
      await initializeStorage();
    } else if (import.meta.env.DEV) initializeBrowserPreview();
    else throw new Error('Please launch Project Entity from its desktop application.');
    root.render(<React.StrictMode><App /></React.StrictMode>);
  } catch (error) {
    root.render(<main style={{ color: 'var(--ui-text)', padding: 40 }}>
      <h1>Project Entity could not start</h1>
      <p>{String(error)}</p>
      <p>Your existing save files have not been replaced. Close the game and retry after resolving the issue.</p>
    </main>);
  }
}
void start();
