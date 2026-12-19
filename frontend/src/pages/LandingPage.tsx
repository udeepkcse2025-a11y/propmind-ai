import Architecture from '../components/Architecture.tsx'
import Features from '../components/Features.tsx'
import Footer from '../components/Footer.tsx'
import Hero from '../components/Hero.tsx'
import Navbar from '../components/Navbar.tsx'

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar />
      <main className="flex-1">
        <Hero />
        <Features />
        <Architecture />
      </main>
      <Footer />
    </div>
  )
}
