import { director } from 'cc';

/** 同一帧共享烟雾检测结果，新增、移除烟雾时立即失效。 */
export const smokeMgr = {
    areas: new Set<() => boolean>(),
    cachedFrame: -1,
    cachedHidden: false,

    invalidate(): void {
        this.cachedFrame = -1;
    },

    get isPlayerHidden(): boolean {
        const frame = director.getTotalFrames();
        if (this.cachedFrame === frame) return this.cachedHidden;
        let hidden = false;
        // 检查所有烟雾，确保进入新烟雾的清除事件先于发现和受击处理。
        for (const containsPlayer of this.areas) {
            if (containsPlayer()) hidden = true;
        }
        this.cachedFrame = frame;
        this.cachedHidden = hidden;
        return hidden;
    },
};
