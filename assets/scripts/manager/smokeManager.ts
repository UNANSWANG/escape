/** 烟雾通过查询回调提供遮蔽状态，避免敌人控制器依赖烟雾组件。 */
export const smokeMgr = {
    areas: new Set<() => boolean>(),

    get isPlayerHidden(): boolean {
        let hidden = false;
        // 检查所有烟雾，确保进入新烟雾的清除事件先于发现和受击处理。
        for (const containsPlayer of this.areas) {
            if (containsPlayer()) hidden = true;
        }
        return hidden;
    },
};
