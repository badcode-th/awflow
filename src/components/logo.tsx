import Image from "next/image";
/** ไฟล์อยู่ที่ public/logo.svg ส่วนไอคอนแท็บใช้ตัว W ตัวเดียวที่ src/app/icon.svg ต้นฉบับอยู่ใน brand/ */
export const Logo = ({ height = 30 }: { height?: number }) => <Image src="/logo.svg" alt="awflow" width={Math.round((height * 70.6) / 22)} height={height} unoptimized />;
