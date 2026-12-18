declare module "react-native-tcp-socket" {
  type ConnectionOptions = {
    host: string;
    port: number;
    interface?: "wifi" | "cellular" | "ethernet";
    connectTimeout?: number;
  };

  type Socket = {
    write(data: string | Uint8Array, encoding?: string): boolean;
    destroy(): void;
    on(event: "connect" | "close" | "data" | "error" | "timeout", listener: (...args: any[]) => void): Socket;
    removeAllListeners(): void;
  };

  const TcpSocket: {
    createConnection(options: ConnectionOptions, callback?: () => void): Socket;
  };

  export default TcpSocket;
}
