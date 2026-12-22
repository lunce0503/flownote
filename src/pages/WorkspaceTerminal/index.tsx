import { Monitor, Plug, Unplug } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { WorkspaceIcon } from '@/shared/ui/featureIcons';
import { hasNativeTerminal, NATIVE_TERMINAL_PATH } from '@/shared/lib/androidApp';
import { useDocumentTitle } from '@/shared/lib/useDocumentTitle';
import '@/shared/styles/workspace.css';
import './workspace-terminal.css';

const preview = import.meta.env.DEV && import.meta.env.VITE_WORKSPACE_TERMINAL_PREVIEW === 'true';

export default function WorkspaceTerminal() {
  useDocumentTitle('원격 터미널');
  const [sampleConnected, setSampleConnected] = useState(false);
  const showSample = preview && sampleConnected;

  return <section className="workspace-terminal workspace-surface" aria-labelledby="workspace-terminal-heading">
    <header className="workspace-document-bar workspace-terminal-header">
      <Link to="/canvas" className="workspace-terminal-action" aria-label="작업 공간으로" title="작업 공간으로">
        <WorkspaceIcon size={19} aria-hidden="true" />
      </Link>
      <h1 id="workspace-terminal-heading" className="workspace-bar-title">원격 터미널</h1>
      {preview && <span className="workspace-terminal-status" role="status">샘플 · {showSample ? '연결됨' : '연결 대기'}</span>}
      {preview ? <button type="button" className="workspace-terminal-action" onClick={() => setSampleConnected(!sampleConnected)}>
        {showSample ? <Unplug size={17} aria-hidden="true" /> : <Plug size={17} aria-hidden="true" />}
        {showSample ? '연결 해제' : '샘플 세션 열기'}
      </button> : hasNativeTerminal && <a className="workspace-terminal-action" href={NATIVE_TERMINAL_PATH}>
        <Plug size={17} aria-hidden="true" />PC 연결 열기
      </a>}
    </header>
    <div className="workspace-terminal-body">
      {showSample ? <section className="workspace-terminal-console" aria-label="샘플 터미널 출력">
        <div className="workspace-terminal-console-header"><Monitor size={16} aria-hidden="true" /><span>예제 PC</span></div>
        <pre><span className="workspace-terminal-prompt">{'fot@preview:~/workspace $ '}</span>{'pwd\n/home/fot/workspace\n\n'}
          <span className="workspace-terminal-prompt">{'fot@preview:~/workspace $ '}</span>{'git status --short\n M notes/study.md\n?? canvas/ideas.md\n\n'}
          <span className="workspace-terminal-prompt">{'fot@preview:~/workspace $ '}</span></pre>
      </section> : <div className="workspace-terminal-empty">
        <Monitor size={30} strokeWidth={1.6} aria-hidden="true" />
        <h2>{preview ? '샘플 세션을 열어보세요' : 'PC에 연결'}</h2>
        <p>{preview ? '예제 PC의 터미널 화면을 확인할 수 있습니다.' : hasNativeTerminal
          ? '저장한 PC를 선택하거나 QR로 새 PC를 등록하세요.'
          : 'PC 연결은 원격 터미널을 지원하는 fot Android 앱에서 열 수 있습니다.'}</p>
      </div>}
    </div>
  </section>;
}
