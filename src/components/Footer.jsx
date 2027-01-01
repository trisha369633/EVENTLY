import { Brand } from './Navbar.jsx'

function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-redesign-inner">
        <Brand />
        <nav aria-label="Footer navigation">
          <a href="/events">Events</a>
          <a href="/#about">About</a>
          <a href="/my-evently?auth=login">Log in</a>
          <span>© 2026 Evently</span>
        </nav>
      </div>
    </footer>
  )
}

export default Footer