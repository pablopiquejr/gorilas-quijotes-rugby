import { Component, type ReactNode } from 'react';

/** Si una pantalla falla, en vez de quedarse en blanco muestra un aviso con salida al menú. */
export class ErrorBoundary extends Component<{ children: ReactNode; onExit: () => void }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(err: Error) { console.error(err); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="screen center col" style={{ gap: 10 }}>
        <h2 className="pink">¡Vaya! Algo ha fallado</h2>
        <div className="small muted">La partida está guardada. Vuelve al menú y continúa.</div>
        <div className="small muted">{this.state.err.message}</div>
        <div className="row">
          <button className="green" onClick={() => { this.setState({ err: null }); this.props.onExit(); }}>Volver al menú</button>
          <button className="dark" onClick={() => location.reload()}>Recargar</button>
        </div>
      </div>
    );
  }
}
