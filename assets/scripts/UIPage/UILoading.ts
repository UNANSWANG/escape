import { _decorator, Component, director, Label, Node, sp, Sprite } from 'cc';
import { ccResTools } from '../extention/resTools';
import { uiMgr } from '../manager/UIManager';
import { jsonMgr } from '../manager/jsonManager';
import { gm, PlatType } from '../manager/gm';
import {  configData, equipmentCommonConfig, GameEvent, playerCommonConfig, soldierCommonConfig, weaponCommonConfig} from '../manager/configData';
import { pData } from '../manager/playerData';
import { audioMgr } from '../manager/audioManager';
import { commonConfig } from '../json/jsonCommon';
import { platformManager } from '../manager/platformManager';
import { ccStorageTools } from '../extention/storageTools';
import { SaveKey } from '../manager/configData';
import { audioPath, UIPath } from '../manager/pathConfig';
import { mapConfig } from '../json/jsonMap';
import { playerMgr } from '../manager/playerManager';
const { ccclass, property } = _decorator;

interface BackgroundLoopData {
    node: Node;
    startX: number;
    loopWidth: number;
}

@ccclass('UILoading')
export class UILoading extends Component {
    @property(Sprite)
    progress: Sprite = null;

    @property(Label)
    percentLab: Label = null;

    /**表格加载完成 */
    tableComplete = false;
    /**界面加载完成 */
    uiComplete = false;

    /**当前进度条百分比 */
    currentProgressPercent = 0;
    /**sdk登录完成 */
    sdkLoginComplete = false;
    /**假进度条到达95%的时间（秒） */
    fakeProgressTime = 3;
    /**假进度条从95%到达99%的时间（秒） */
    fakeProgressTime2 = 2;
    /**假进度条从99%到达100%的时间（秒） */
    fakeProgressTime3 = 10;
    /**假进度条已运行时间 */
    private fakeProgressElapsedTime = 0;
    /**是否已经准备跳转场景 */
    private isSceneLoading = false;
    private guidePreload: Promise<void> = null;
    private guideReady = false;

    start() {
        this.refreshProgress();
        this.initData().catch(error => {
            console.error('启动资源加载失败', error);
        });
    }

    /**拼接背景向右无缝循环移动 */
    private updateBackgroundLoop(loopData: BackgroundLoopData, moveSpeed: number, deltaTime: number) {
        if (!loopData || loopData.loopWidth <= 0 || moveSpeed <= 0) {
            return;
        }

        let nodePos = loopData.node.position;
        let moveOffset = (nodePos.x - loopData.startX + moveSpeed * deltaTime) % loopData.loopWidth;
        loopData.node.setPosition(loopData.startX + moveOffset, nodePos.y, nodePos.z);
    }

    protected update(deltaTime: number): void {

        if (this.currentProgressPercent >= 1) {
            return;
        }

        this.fakeProgressElapsedTime += deltaTime;
        let firstProgressTime = Math.max(this.fakeProgressTime, 0);
        let secondProgressTime = Math.max(this.fakeProgressTime2, 0);
        let thirdProgressTime = Math.max(this.fakeProgressTime3, 0);
        if (firstProgressTime > 0 && this.fakeProgressElapsedTime < firstProgressTime) {
            this.currentProgressPercent = this.fakeProgressElapsedTime / firstProgressTime * 0.95;
        } else if (secondProgressTime > 0 && this.fakeProgressElapsedTime < firstProgressTime + secondProgressTime) {
            let secondElapsedTime = this.fakeProgressElapsedTime - firstProgressTime;
            this.currentProgressPercent = 0.95 + secondElapsedTime / secondProgressTime * 0.04;
        } else {
            let thirdElapsedTime = this.fakeProgressElapsedTime - firstProgressTime - secondProgressTime;
            if (thirdProgressTime <= 0) {
                this.currentProgressPercent = 1;
            } else {
                this.currentProgressPercent = 0.99 + Math.min(thirdElapsedTime / thirdProgressTime, 1) * 0.01;
            }
        }
        this.refreshProgress();
    }

    protected onEnable(): void {
        gm.Event.on(GameEvent.tableLoadComplete, this.tableLoadComplete, this);
        gm.Event.on(GameEvent.checkLoginLoad, this.checkLoadComplete, this);
        gm.Event.on(GameEvent.commonTableFinish, this.commonTableFinish, this);
    }

    protected onDisable(): void {
        gm.Event.off(GameEvent.tableLoadComplete, this.tableLoadComplete, this);
        gm.Event.off(GameEvent.checkLoginLoad, this.checkLoadComplete, this);
        gm.Event.off(GameEvent.commonTableFinish, this.commonTableFinish, this);
    }

    async initData() {
        const bundleReady = this.preLoadBundle();
        await Promise.all([
            bundleReady,
            (async () => {
                await platformManager.localReady;
                await jsonMgr.preload(bundleReady);
            })(),
            (async () => {
                await platformManager.ready;
                audioMgr.initStorageData();
                this.initStorageData();
                this.initSDK();
                if (ccStorageTools.getNumberData(SaveKey.gameGuide) !== 1) {
                    void this.preLoadGuideFixedResources(bundleReady).catch(error => {
                        console.warn('首局固定资源提前加载失败，准备引导时将重试', error);
                    });
                }
            })(),
        ]);

        if (ccStorageTools.getNumberData(SaveKey.gameGuide) === 1) {
            audioMgr.playBackgroundMusic();
        }

        // 未完成引导时只准备局内通用资源；配置就绪后补齐首局，主页延后加载。
        await Promise.all([this.loadTable(), this.preLoadPage()]);
    }

    /**预加载bundle */
    async preLoadBundle() {
        uiMgr.resBundle = await ccResTools.loadBundle("res");
    }

    /**预加载界面 */
    async preLoadPage() {
        const enterGuideGame = ccStorageTools.getNumberData(SaveKey.gameGuide) !== 1;
        await Promise.all([
            uiMgr.preLoadStartup(enterGuideGame),
            audioMgr.preloadAudio(uiMgr.resBundle, enterGuideGame
                ? [audioPath.helicopter]
                : [audioPath.background, audioPath.click]),
        ]);
        this.uiComplete = true;
        this.checkLoadComplete();
    }

    /**刷新进度条 */
    refreshProgress() {
        let progressPercent = Math.min(Math.max(this.currentProgressPercent, 0), 1);
        this.progress.fillRange = progressPercent;
        this.percentLab.string = `${(progressPercent * 100).toFixed(0)}%`;
    }

    /**加载表格 */
    loadTable() {
        return jsonMgr.load();
    }

    /**表格加载完成 */
    tableLoadComplete() {
        // 玩家存档已恢复、地图表已加载，补齐首次进入及遗漏的地图解锁。
        pData.checkMapUnlocks();
        this.tableComplete = true;
        this.startGuidePreload();
        this.checkLoadComplete();
    }

    /**确认进入引导后，在读表期间提前加载首局固定资源。 */
    private async preLoadGuideFixedResources(bundleReady: Promise<void>) {
        await Promise.all([
            uiMgr.preLoadMap(0),
            bundleReady.then(() => Promise.all([
                uiMgr.preLoadGame(),
                uiMgr.preLoadPage(UIPath.UIGameGuide),
            ])),
        ]);
    }

    /**配置表和登录完成后立即准备首局资源，与启动界面资源并行。 */
    private startGuidePreload() {
        if (ccStorageTools.getNumberData(SaveKey.gameGuide) === 1
            || !this.tableComplete || !gm.isLogin || this.guidePreload) {
            return;
        }

        this.guidePreload = this.prepareGuideGame();
        void this.guidePreload.then(() => {
            this.guideReady = true;
            this.checkLoadComplete();
        }).catch(error => {
            console.error('引导开局资源加载失败', error);
            this.guidePreload = null;
        });
    }

    /**加载完成判断 */
    checkLoadComplete() {
        if (this.isSceneLoading || !this.tableComplete || !this.uiComplete || !gm.isLogin || !this.sdkLoginComplete) {
            return;
        }

        if (ccStorageTools.getNumberData(SaveKey.gameGuide) !== 1 && !this.guideReady) {
            this.startGuidePreload();
            return;
        }

        this.isSceneLoading = true;
        this.currentProgressPercent = 1;
        this.refreshProgress();
        this.scheduleOnce(() => director.loadScene("main"), 0);
    }

    /**表格和登录就绪后准备完整首局，跳过匹配表现但沿用匹配阵容生成。 */
    private async prepareGuideGame() {
        const map = mapConfig.getDataByMapIdx(0).slice()
            .sort((a, b) => a.difficultyType - b.difficultyType)[0];
        if (!map) throw new Error('第一张地图没有可用的难度配置');
        pData.prepareGuideEquipment();
        pData.selectMapData = [map.mapIdx, map.difficultyType];
        playerMgr.prepareMatch(map.mapIdx, map.difficultyType, map.gameNumber);
        await Promise.all([
            uiMgr.preLoadPage(UIPath.UIGameGuide),
            uiMgr.preLoadMatch(map.mapIdx, playerMgr.matchedAIRoles, true),
        ]);
    }

    /**通用配置表加载完成 */
    commonTableFinish() {
        //通用配置
        configData.moveSpeed = Number(commonConfig.getValue("moveSpeed"));
        configData.loadCircleTime = Number(commonConfig.getValue("loadCircleTime"));
        configData.drugUseTime = Number(commonConfig.getValue("drugUseTime"));
        configData.drugUseTimeBig = Number(commonConfig.getValue("drugUseTimeBig"));
        configData.leaveTime = Number(commonConfig.getValue("leaveTime"));
        configData.equipmentSellPercent = Number(commonConfig.getValue("equipmentSellPercent")) / 100;
        configData.collectionBookGold = JSON.parse(commonConfig.getValue("collectionBookGold"));

        //玩家通用配置
        playerCommonConfig.gunResetTime = Number(commonConfig.getValue("gunResetTime"));

        //小兵通用配置
        soldierCommonConfig.patrolWaitTime = JSON.parse(commonConfig.getValue("patrolWaitTime"));

        //武器通用配置
        weaponCommonConfig.attackRangePercent = JSON.parse(commonConfig.getValue("attackRangePercent"));
        weaponCommonConfig.attackIntervalRangePercent = JSON.parse(commonConfig.getValue("attackIntervalRangePercent"));
        weaponCommonConfig.capacityRangePercent = JSON.parse(commonConfig.getValue("capacityRangePercent"));
        weaponCommonConfig.attackRangeRangePercent = JSON.parse(commonConfig.getValue("attackRangeRangePercent"));
        weaponCommonConfig.speedRangePercent = JSON.parse(commonConfig.getValue("speedRangePercent"));

        //装备通用配置
        equipmentCommonConfig.capacityRangePercent = JSON.parse(commonConfig.getValue("capacityRangePercent"));
        equipmentCommonConfig.armorRangePercent = JSON.parse(commonConfig.getValue("armorRangePercent"));
        equipmentCommonConfig.invincibleRangePercent = JSON.parse(commonConfig.getValue("invincibleRangePercent"));
        
        console.log("------------>公共配置表数据同步完毕");
    }

    initSDK() {
        this.sdkLoginComplete = false;
        if (gm.API.PLAT && gm.API.PLAT.HgSdk) {
            console.log("初始化HgSdk");
            gm.hgSdk = new gm.API.PLAT.HgSdk();
            gm.hgSdk.init((res) => {
                const gameId = res.game_id
                const status = res.status
                this.sdkLoginComplete = true;
                this.checkLoadComplete();

                if (status === 0) {
                    // 调用登录
                    gm.hgSdk.login((res) => {
                        // console.log("登录成功，uid:", res.uid, "token:", res.token);
                    })
                }
            })
        } else {
            this.sdkLoginComplete = true;
            console.warn("没有HgSdk对象");
        }
    }

    /**初始化存储数据 */
    initStorageData() {
        pData.initData();
    }

}
