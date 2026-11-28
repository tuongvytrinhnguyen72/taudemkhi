export type SprayerPartId =
  | 'pumpHandle'
  | 'piston'
  | 'cylinder'
  | 'waterTube'
  | 'valve'
  | 'nozzle';

export type NozzleState = 'closed' | 'spraying' | 'no_pressure' | 'empty_air' | 'empty';

export interface SprayerControls {
  autoPump: boolean;
  valveLockedOpen: boolean;
  showLabelsAndArrows: boolean;
  audioEnabled: boolean;
}

export interface SprayerMetrics {
  p0Kpa: number; // 101.3 kPa
  pGasKpa: number; // Air pressure inside bottle (kPa)
  deltaPKpa: number; // pGas - p0 (kPa)
  waterPercent: number; // 0..100% of total bottle capacity (starts at 65%)
  waterVolumeMl: number; // 0..1000 ml
  airVolumeMl: number; // 0..1000 ml
  pumpPosition: number; // 0 (pushed down) .. 1 (pulled up)
  valveOpen: boolean;
  nozzleState: NozzleState;
  nozzleStateLabel: string;
  sprayIntensity: number; // 0..1
  sprayRangeCm: number; // Estimated spray reach in cm
  pumpCount: number;
  isLowPressureWarning: boolean;
  statusExplanation: string;
}

export interface ProjectedPartLabel {
  id: SprayerPartId;
  x: number;
  y: number;
  visible: boolean;
}

export interface PartAnnotation {
  id: SprayerPartId;
  label: string; // Exact textbook label from Hình 16.11
  subtitle: string;
  description: string;
  physicsRole: string;
}

export const DEFAULT_CONTROLS: SprayerControls = {
  autoPump: false,
  valveLockedOpen: false,
  showLabelsAndArrows: true,
  audioEnabled: false,
};

export const PART_ANNOTATIONS: Record<SprayerPartId, PartAnnotation> = {
  pumpHandle: {
    id: 'pumpHandle',
    label: 'Tay bơm',
    subtitle: 'Tay nắm chữ T màu vàng (kéo/ấn trực tiếp)',
    description:
      'Tay bơm đặt ở đỉnh bình nối cứng với trục Pit-tông. Kéo lên và ấn xuống liên tục để nạp thêm không khí vào bên trong bình.',
    physicsRole:
      'Truyền lực tay trực tiếp để dịch chuyển Pit-tông nén không khí từ bên ngoài vào khoang chứa.',
  },
  piston: {
    id: 'piston',
    label: 'Pit-tông',
    subtitle: 'Đĩa nén có gioăng kín trượt trong xi lanh',
    description:
      'Chuyển động tịnh tiến lên xuống khít sát bên trong Ống xi lanh. Khi kéo lên sẽ hút khí mới; khi ấn xuống sẽ nén khí qua van đáy vào bình.',
    physicsRole:
      'Giảm thể tích khí trong xi lanh để tăng áp suất, đẩy không khí đi qua van một chiều vào khoang bình.',
  },
  cylinder: {
    id: 'cylinder',
    label: 'Ống xi lanh',
    subtitle: 'Buồng bơm trong suốt nằm giữa thân bình',
    description:
      'Ống trụ trong suốt cắm thẳng vào tâm bình chứa, có van một chiều ở đáy ngăn nước và khí nén trào ngược lên trên.',
    physicsRole:
      'Dẫn hướng chuyển động của Pit-tông và tạo khoang nén khí kín trước khi nạp khí vào bình.',
  },
  waterTube: {
    id: 'waterTube',
    label: 'Ống nước',
    subtitle: 'Ống dẫn mảnh cắm sát đáy có đầu lọc vàng',
    description:
      'Ống dẫn nhỏ đặt bên phải trong bình, một đầu có lưới lọc vàng nhúng sát đáy nước, đầu kia nối trực tiếp lên cụm Van và Vòi phun.',
    physicsRole:
      'Là đường dẫn để nước bị áp suất khí nén đẩy từ đáy bình dâng thẳng lên Vòi phun khi mở Van.',
  },
  valve: {
    id: 'valve',
    label: 'Van',
    subtitle: 'Cò bóp và khóa mở dòng nước (nhấn giữ trực tiếp)',
    description:
      'Đặt ngay phía trên tay cầm cong màu xanh lá. Khi bóp cò, chốt van mở thông đường dẫn từ Ống nước ra Vòi phun; khi thả tay, van đóng kín giữ áp suất.',
    physicsRole:
      'Đóng/mở sự thông nhau giữa khoang áp suất cao bên trong bình với áp suất khí quyển bên ngoài.',
  },
  nozzle: {
    id: 'nozzle',
    label: 'Vòi phun',
    subtitle: 'Đầu phun màu đồng/cam hướng sang phải',
    description:
      'Đầu phun tiết diện hẹp giúp tia nước thoát ra với tốc độ lớn và tơi mịn thành dòng/sương nước mượt mà.',
    physicsRole:
      'Biến đổi độ chênh áp suất (p_khí − p₀) thành động năng tia nước; chênh áp càng lớn, tia phun càng mạnh và xa.',
  },
};
