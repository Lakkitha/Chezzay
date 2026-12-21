import { useGame } from '../app/gameStore'
import { UnlockNotices } from './Achievements'
import { Board } from './Board'
import { NoticeBar } from './NoticeBar'
import { ScoreSheet } from './ScoreSheet'
import { Setup } from './Setup'

export function App() {
  const screen = useGame((s) => s.screen)
  return (
    <main className="table">
      <div className="board-column">
        <NoticeBar />
        <Board />
      </div>
      {screen === 'setup' ? <Setup /> : <ScoreSheet />}
      <UnlockNotices />
    </main>
  )
}
