/**游戏配置 */
export const configData = {
    /**人物移动速度 */
    moveSpeed: 300,
    /**投掷物飞行速度（地图单位/秒，需大于 0，按起点到落点的直线距离计算） */
    throwFlightSpeed: 600,
    /**投掷物每秒顺时针旋转圈数，0 表示不旋转 */
    throwRotationsPerSecond: 3,
    /**人机匹配显示时间区间（秒）不做读表 */
    roleMatchTime: [0.5, 2],
    /**上报排名值的模式系数（rank = 模式ID * 系数 + 该模式关卡数）不做读表 */
    rankModeFactor: 100000,
    /**搜索物品加载单圈时间 */
    loadCircleTime: 0.5,
    /**小药品使用时间（秒） */
    drugUseTime: 2,
    /**大药品使用时间（秒） */
    drugUseTimeBig: 4,
    /**撤离时间（秒） */
    leaveTime: 10,
    /**装备售卖百分比 */
    equipmentSellPercent: 0.6,
    /**收藏品图鉴金币 */
    collectionBookGold: [1, 2, 3, 5, 10],
    /**小兵动画数量 */
    soldierAnimCount: 5,
    /**boss技能指示器边缘颜色 */
    skillRangeColor: "#ac3b3b",
    /**角色范围圈与技能摇杆颜色：0 默认，1 取消施法。 */
    roleRangeColor: ["#57bff4","#FF2929"],
    /**空投配置*/
    airdropConfig: ["空投","#FF2929"],
}

/**武器通用配置 */
export const weaponCommonConfig = {
    /**攻击力区间 */
    attackRangePercent: [2, 30],
    /**攻速区间 */
    attackIntervalRangePercent: [0, 1.5],
    /**弹夹容量区间 */
    capacityRangePercent: [0, 90],
    /**射程区间 */
    attackRangeRangePercent: [50, 700],
    /**移速区间 */
    speedRangePercent: [0, 100],
}

/**装备通用配置 */
export const equipmentCommonConfig = {
    /**背包容量区间 */
    capacityRangePercent: [0, 90],
    /**护甲值区间 */
    armorRangePercent: [0, 100],
    /**免伤区间 */
    invincibleRangePercent: [0, 60],
}

/**玩家通用配置（暂不读表） */
export const playerCommonConfig = {
    /**枪口回正时间（秒） */
    gunResetTime: 1,
}

/**敌人通用配置 */
export const enemyCommonConfig = {
    /**每秒回血量百分比 */
    hpRegenPercent: 0.1,
    /**每秒怒气自然增长值 */
    rageRegen: 1,
    /**每秒怒气自然缩减值 */
    rageDecay: 10,
}

/**AI通用配置 */
export const aiCommonConfig = {
    /**巡逻范围 */
    patrolRange: 600,
    /**巡逻停留时间（秒） */
    patrolStayTime: 2,
}

/**小兵通用配置 */
export const soldierCommonConfig = {
    /**巡逻等待时间（秒） */
    patrolWaitTime: [2, 5],
    /**npc攻击力百分比 */
    npcAttackPercent: 0.2,
    /**npc的攻击范围百分比 */
    npcAttackRangePercent: 0.8,
    /**npc的射速百分比 */
    npcFireRatePercent: 0.8,
}

/**gm配置 */
export const gmConfig = {
    /**是否只攻击自身 */
    onlyAttackSelf: false,
    /**是否免广告 */
    isFreeAd: false,
    /**boss是否无敌 */
    isBossInvincible: false,
    /**强制引导 */
    forceGuide: false,
}

/**游戏事件 */
export enum GameEvent {
    /**界面打开或关闭，参数为界面名称 */
    uiPageChanged = "uiPageChanged",
    /**平台获取头像昵称后刷新用户展示。 */
    refreshUserProfile = "refreshUserProfile",
    /** Boss 追击状态变化，参数为 Boss 实例和是否追击。 */
    bossChaseChanged = "bossChaseChanged",
    /** Boss 血量变化，参数为 Boss 实例和是否立即同步虚影。 */
    bossHpChanged = "bossHpChanged",
    /**游戏暂停 */
    gamePause = "gamePause",
    /**游戏继续 */
    gameResume = "gameResume",
    /**刷新红点 */
    refreshRed = "refreshRed",
    /**每日任务进度、限时道具数量或领取记录变化时刷新任务红点 */
    refreshDailyTask = "refreshDailyTask",
    /**单张配置表加载完成，参数为表名 */
    loadTable = "loadTable",
    /**平台登录成功后通知加载页检查是否可以进入游戏 */
    checkLoginLoad = "checkLoginLoad",
    /**全部表格加载完成回调 */
    tableLoadComplete = "tableLoadComplete",
    /**资源加载进度，参数为 [已完成数量, 总数量, 资源路径] */
    loading = "loading",
    /**刷新游戏关卡 */
    refreshGameLevel = "refreshGameLevel",
    /**复活游戏 */
    resurrectionGame = "resurrectionGame",
    /**刷新道具 */
    refreshProps = "refreshProps",
    /**关闭奖励界面 */
    closeRewardPage = "closeRewardPage",
    /**侧边栏回调 */
    revisitSidebar = "revisitSidebar",
    /**刷新游戏摄像机视角 */
    refreshGameCamera = "refreshGameCamera",
    /**刷新游戏外货币（场外） */
    refreshPlayerMonetary = "refreshPlayerMonetary",
    /**通用配置表加载完成 */
    commonTableFinish = "commonTableFinish",
    /**游戏内增加货币 */
    addGameMonetary = "addGameMonetary",
    /**通过调试功能解锁全部角色皮肤 */
    fullSkin = "fullSkin",
    /**刷新角色皮肤 */
    refreshRoleSkin = "refreshRoleSkin",
    /**确认地图选择后通知主页刷新地图名称和难度 */
    refreshMapSelection = "refreshMapSelection",
    /**清除地图选择记录后通知地图界面重置选中状态 */
    resetMapSelection = "resetMapSelection",
    /**展示物品变化后刷新主页的展示栏 */
    refreshShowContent = "refreshShowContent",
    /**刷新角色头盔和护甲的显示状态 */
    refreshEquipmentDisplay = "refreshEquipmentDisplay",
    /**刷新当前段位及积分 */
    refreshRank = "refreshRank",
}

/**货币类型 */
export enum MonetaryType {
    /**银币 */
    silver,
    /**金币 */
    gold,
}

/**Boss 图鉴状态 */
export enum BossBookState {
    /**未解锁 */
    Locked = 0,
    /**已解锁 */
    Unlocked = 1,
    /**已击败 */
    Defeated = 2,
}

/**地图难度名称 */
export const difficultyNames = ['常规', '机密', '绝密'];
/**地图难度颜色 */
export const mapDifficultyColorArr = ["#71F452", "#FFD709", "#FF0635"];
/**飘字颜色：0 为玩家受到治疗，1 为所有目标受到伤害。 */
export const floatColorArr = ["#71F452", "#FF0635", "#8809ff",];

/**本地与云端存储的键值，由 storageTools 统一分流。 */
export enum SaveKey {
    dailyTask = "dailyTask",
    /**云端游戏操作引导：0 未引导，1 已引导；缺省按 0 处理。 */
    gameGuide = "gameGuide",
    /**当前段位，索引上限为段位表最后一项 */
    rank = "rank",
    /**当前段位内的积分 */
    rankScore = "rankScore",
    /**已确认的地图选择，格式为 [地图索引, 难度类型] */
    selectMapData = "selectMapData",
    /**本地已选过的地图难度，键为 mapIdx_difficultyType，默认包含 0_0 */
    selectedMaps = "selectedMaps",
    /**本地地图入口引导：1 已完成，缺省未完成 */
    mapGuide = "mapGuide",
    /**已永久解锁的地图难度，格式为 [[地图索引, 难度], ...] */
    unlockedMaps = "unlockedMaps",
    /**银币 */
    money = "money",
    /**金币 */
    gold = "gold",
    /**累计签到天数 */
    signDays = "signDays",
    /**今日是否已签到 */
    isGetSign = "isGetSign",
    /**仓库数据 */
    storehouse = "storehouse",
    /**黑市商品快照、折扣保底次数及本批数据的有效期 */
    marketStore = "marketStore",
    /**云端限时礼包列表，每条记录为 [礼包 ID, 到期时间戳（秒）, [[物品 ID, 数量], ...]] */
    limitedGifts = "limitedGifts",
    /**云端新手礼包单条记录，格式为 [礼包 ID, 到期时间戳（秒）, [[角色 ID, 1]]]，领取或过期后为 null */
    starterGift = "starterGift",
    /**云端新手礼包发放标记，1 表示已发放，用于防止重复发放 */
    starterGiftGranted = "starterGiftGranted",
    /**云端每日礼包发放进度，格式为 [当天零点时间戳（秒）, 上次发放的礼包 ID, 发放时间戳（秒）] */
    dailyGiftProgress = "dailyGiftProgress",
    /**显示物品 */
    showItems = "showItems",
    /**最近一次失败丢失的背包物品及穿戴装备，格式为 [[itemId, 数量], ...] */
    lostItems = "lostItems",
    /**已解锁藏品的 itemId 列表 */
    unlockedCollections = "unlockedCollections",
    /**已领取图鉴奖励的藏品 itemId 列表 */
    claimedCollectionRewards = "claimedCollectionRewards",
    /**Boss 图鉴状态，按 boss 配置的 id 保存 */
    bossBookStates = "bossBookStates",
    /**当前装备 itemId 数据 */
    equipmentIds = "equipmentIds",
    /**角色等级，按角色 id 保存 */
    roleLevels = "roleLevels",
    /**当前出战角色 id */
    roleId = "roleId",
    /**已解锁角色 id 列表，默认角色始终解锁 */
    unlockedRoles = "unlockedRoles",
    /**音效开关 */
    effect = "effect",
    /**音效音量 */
    effectVolume = "effectVolume",
    /**音乐开关 */
    music = "music",
    /**音乐音量 */
    musicVolume = "musicVolume",
    /**振动开关 */
    vibrat = "vibrat",
    /**今日是否领取过侧边栏奖励 */
    isGetRevisit = "isGetRevisit",
    /**今日是否已分享领取银币补充奖励 */
    moneyAddShare = "moneyAddShare",
    /**用户头像 */
    avatarUrl = "avatarUrl",
    /**是否免广告（gm配置） */
    isFreeAd = "isFreeAd",
    /**本地配置表开关，1 表示优先读取项目内的配置表 */
    useLocalTable = "useLocalTable",
    /**是否开启自动瞄准 */
    isAutoAiming = "isAutoAiming",
    /**是否显示装备 */
    isShowEquipment = "isShowEquipment",
}

/**品质颜色 */
export let QualityColorArr = [
    /**绿色 */
    "#92D4B3",
    /**蓝色 */
    "#91D1FF",
    /**紫色 */
    "#AA8DFF",
    /**金色 */
    "#FFEB8D",
    /**红色 */
    "#FF5757",
]


