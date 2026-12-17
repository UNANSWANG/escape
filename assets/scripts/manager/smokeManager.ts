import { director } from 'cc';
import type { UITransform } from 'cc';

/** 同一帧共享烟雾检测结果，新增、移除烟雾时立即失效。 */
export const smokeMgr = {
    areas: new Map<() => boolean, UITransform>(),
    cachedFrame: -1,
    cachedHidden: false,

    invalidate(): void {
        this.cachedFrame = -1;
    },

    intersectsArea(hitArea: UITransform): boolean {
        if (!this.areas.size || !hitArea?.isValid) return false;
        const bounds = hitArea.getBoundingBoxToWorld();
        for (const area of this.areas.values()) {
            if (area?.isValid && area.node.activeInHierarchy && area.getBoundingBoxToWorld().intersects(bounds)) return true;
        }
        return false;
    },

    get isPlayerHidden(): boolean {
        const frame = director.getTotalFrames();
        if (this.cachedFrame === frame) return this.cachedHidden;
        let hidden = false;
        // 检查所有烟雾，确保进入新烟雾的清除事件先于发现和受击处理。
        for (const containsPlayer of this.areas.keys()) {
            if (containsPlayer()) hidden = true;
        }
        this.cachedFrame = frame;
        this.cachedHidden = hidden;
        return hidden;
    },
};
