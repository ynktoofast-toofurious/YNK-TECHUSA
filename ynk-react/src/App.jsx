import { useEffect } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { trackPageView } from './utils/tracking'
import Navbar from './components/Navbar'
import Footer from './components/Footer'
import ScrollToTop from './components/ScrollToTop'
import LanguagePopup from './components/LanguagePopup'
import AccessGate from './components/AccessGate'
import CookieConsent from './components/CookieConsent'
import ServiceNotice from './components/ServiceNotice'
import ServiceBanner from './components/ServiceBanner'
import { AccessProvider, useAccess } from './context/AccessContext'
import IdentityProvider from './context/IdentityProvider'
import AccountDialog from './components/AccountDialog'
import Home from './pages/Home'
import ITServices from './pages/ITServices'
import Branding from './pages/Branding'
import ConsultantsPortal from './pages/ConsultantsPortal'
import StartProject from './pages/StartProject'
import Latest from './pages/Latest'
import Vault from './pages/Vault'
import DrcStudy from './pages/DrcStudy'
import About from './pages/About'
import Book from './pages/Book'
import Article from './pages/Article'
import Lab from './pages/Lab'
import Data from './pages/Data'
import Engineering from './pages/Engineering'
import Solutions from './pages/Solutions'
import NotFound from './pages/NotFound'

const PAGE_MAP = {
  '/': 'home',
  '/it-services': 'it-services',
  '/branding': 'branding',
  '/consultants': 'consultants',
  '/start-project': 'start-project',
  '/latest': 'latest',
  '/vault': 'vault',
  '/vault/drc-government': 'vault-drc-study',
  '/about': 'about',
  '/book': 'book',
  '/lab': 'lab',
  '/data': 'data',
  '/engineering': 'engineering',
}

function LegacyQuoteRedirect() {
  const { search } = useLocation()
  return <Navigate to={`/start-project${search}`} replace />
}

function ProtectedRoute({ children }) {
  const { isUnlocked } = useAccess()
  const location = useLocation()
  if (!isUnlocked) {
    return <AccessGate redirectTo={location.pathname} />
  }
  return children
}

function App() {
  const location = useLocation()

  useEffect(() => {
    const page = PAGE_MAP[location.pathname] || 'other'
    trackPageView(page)
  }, [location.pathname])

  return (
    <IdentityProvider>
      <AccessProvider>
        <LanguagePopup />
        <ScrollToTop />
        <CookieConsent />
        <ServiceNotice />
        <ServiceBanner />
        <Navbar />
        <AccountDialog />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/start-project" element={<StartProject />} />
          <Route path="/book" element={<Book />} />
          <Route path="/latest" element={<Latest />} />
          <Route path="/latest/:slug" element={<Article />} />
          <Route path="/lab" element={<Lab />} />
          <Route path="/lab/:modelId" element={<Lab />} />
          <Route path="/data" element={<Data />} />
          <Route path="/data/:id" element={<Data />} />
          <Route path="/engineering" element={<Engineering />} />
          <Route path="/solutions" element={<Solutions />} />
          <Route path="/solutions/:id" element={<Solutions />} />
          <Route path="/vault" element={<Vault />} />
          <Route path="/vault/drc-government" element={<DrcStudy />} />
          <Route path="/about" element={<About />} />
          <Route path="/request-quote" element={<LegacyQuoteRedirect />} />
          <Route path="/yb-Printing/*" element={<Navigate to="/start-project" replace />} />
          <Route path="/it-services" element={<ProtectedRoute><ITServices /></ProtectedRoute>} />
          <Route path="/branding" element={<ProtectedRoute><Branding /></ProtectedRoute>} />
          <Route path="/consultants" element={<ProtectedRoute><ConsultantsPortal /></ProtectedRoute>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        <Footer />
      </AccessProvider>
    </IdentityProvider>
  )
}

export default App
