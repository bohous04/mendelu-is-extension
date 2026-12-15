import { Component, type ComponentChildren } from 'preact';

type Props = { onError: (error: unknown) => void; children: ComponentChildren };

/** Root error boundary: any render failure hands the page back to IS instead of leaving it blank. */
export class Boundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  componentDidCatch(error: unknown) {
    this.setState({ failed: true });
    this.props.onError(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
