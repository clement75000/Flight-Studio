import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { App } from './App';
import { ChartsPage } from './flight/ChartsPage';
import { CutPage } from './flight/CutPage';
import { FlightFrame } from './flight/FlightFrame';
import { LogPage } from './flight/LogPage';
import { PublishPage } from './flight/PublishPage';
import { ShortsPage } from './flight/ShortsPage';
import { SoundPage } from './flight/SoundPage';
import { FlightsPage } from './flights/FlightsPage';
import { RecordPage } from './record/RecordPage';
import { SettingsPage } from './settings/SettingsPage';
import { queries } from './shared/api';
import { startTheme } from './shared/theme';
import { StoragePage } from './storage/StoragePage';
import { UsagePage } from './usage/UsagePage';

startTheme();

const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queries}>
        <BrowserRouter>
          <Routes>
            <Route element={<App />}>
              <Route index element={<FlightsPage />} />
              <Route path="record" element={<RecordPage />} />
              <Route path="usage" element={<UsagePage />} />
              <Route path="storage" element={<StoragePage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="flight/:id" element={<FlightFrame />}>
                <Route index element={<LogPage />} />
                <Route path="charts" element={<ChartsPage />} />
                <Route path="cut" element={<CutPage />} />
                <Route path="sound" element={<SoundPage />} />
                <Route path="shorts" element={<ShortsPage />} />
                <Route path="publish" element={<PublishPage />} />
              </Route>
              <Route
                path="*"
                element={
                  <main className="page">
                    <h1>There is nothing here</h1>
                  </main>
                }
              />
            </Route>
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
