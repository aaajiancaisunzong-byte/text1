import { AuthProvider, useAuth } from './auth'
import ChatPage from './pages/ChatPage'
import LoginPage from './pages/LoginPage'
import './styles.css'

function Shell() {
  const { token } = useAuth()
  return token ? <ChatPage /> : <LoginPage />
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  )
}
