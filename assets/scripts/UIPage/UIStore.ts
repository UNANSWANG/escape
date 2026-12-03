import { _decorator, Node, Prefab, Label, instantiate, director, Director } from 'cc';
import { UIBase } from './UIBase';
import { ItemPath, UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
import { ccTools } from '../extention/generalTools';
import { storePageBase } from './store/storePageBase';
import { marketStorePage } from './store/marketStorePage';
import { videoMgr } from '../manager/videoManager';
const { ccclass, property } = _decorator;

@ccclass('UIStore')
export class UIStore extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Node)
    tabContent: Node;

    @property(Node)
    pageContent: Node;

    @property(Node)
    refreshBtn: Node;

    @property(Prefab)
    storeTabPrefab: Prefab;

    /**页签名称 */
    private storeTabNames: string[] = ["黑市", "超武", "武器", "装备", "道具"];
    /**页签数组 */
    private storeTabsArray: number[] = [0, 1, 2, 3];
    private pageLoadId = 0;
    private selectedTabIndex = 0;
    private tabsInitialized = false;
    private preloadVersion = 0;
    private refreshingMarket = false;
    private storePages = new Map<number, Node>();
    private storePageLoads = new Map<number, Promise<Node | null>>();

    protected onLoad(): void {
        if (this.refreshBtn) this.refreshBtn.active = false;
        this.bindBtn();
    }

    onUI_Open() {
        this.preloadVersion++;
        this.initData();
    }

    initData() {
        if (!this.tabsInitialized) {
            this.initTabs();
            this.tabsInitialized = true;
        }
        const version = this.preloadVersion;
        void this.clickTabBtn(this.selectedTabIndex).then(() => this.preloadStorePages(version));
    }

    /**首屏显示后逐帧预热其余页签模板，关闭或重开后停止后续任务。 */
    private async preloadStorePages(version: number) {
        const paths = [ItemPath.storeItem, ItemPath.superWeaponItem,
        ...this.storeTabsArray.map(index => UIPath.storePage + index)];
        for (const path of paths) {
            await new Promise<void>(resolve => director.once(Director.EVENT_AFTER_DRAW, () => resolve()));
            if (!this.isValid || !this.node.activeInHierarchy || version !== this.preloadVersion) return;
            try {
                await uiMgr.preLoadPrefab(path);
            } catch (error) {
                console.warn(`商城模板预加载失败: ${path}`, error);
            }
        }
    }

    private initTabs() {
        ccTools.destroyAllChild(this.tabContent);
        this.storeTabsArray.forEach((tabIndex, index) => {
            const tabNode = instantiate(this.storeTabPrefab);
            this.tabContent.addChild(tabNode);
            const nameLab = tabNode.getChildByName("lab")?.getComponent(Label);
            if (nameLab) {
                nameLab.string = this.storeTabNames[tabIndex] ?? "";
            }
            const button = tabNode.getComponent(zoomButton) ?? tabNode.addComponent(zoomButton);
            button.onClick = this.clickTabBtn.bind(this, index);
        });
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
        if (this.refreshBtn) {
            const button = this.refreshBtn.getComponent(zoomButton) ?? this.refreshBtn.addComponent(zoomButton);
            button.onClick = this.clickRefreshBtn.bind(this);
            const ad = this.refreshBtn.getChildByName('ad');
            const share = this.refreshBtn.getChildByName('share');
            if (ad) ad.active = true;
            if (share) share.active = false;
        }
    }

    getWeaponGuideTab(): Node {
        return this.tabContent.children[this.storeTabsArray.indexOf(2)];
    }



    async openWeaponGuidePage(): Promise<Node> {
        await this.clickTabBtn(this.storeTabsArray.indexOf(2));
        const page = this.storePages.get(2);
        if (!page?.isValid || !page.activeInHierarchy) throw new Error('武器商城页未就绪');
        return page;
    }

    private async loadStorePage(storeTabIndex: number): Promise<Node | null> {
        const pagePath = UIPath.storePage + storeTabIndex;
        const pagePrefab = await uiMgr.preLoadPrefab(pagePath);
        if (!this.node.isValid || !this.pageContent.isValid) {
            return null;
        }
        if (!pagePrefab) {
            console.warn(`加载商店子界面失败: ${pagePath}`);
            return null;
        }
        const pageNode = instantiate(pagePrefab);
        pageNode.active = false;
        this.pageContent.addChild(pageNode);
        pageNode.setPosition(0, 0, 0);
        try {
            await pageNode.getComponent(storePageBase)?.initData();
        } catch (error) {
            pageNode.destroy();
            throw error;
        }
        if (!this.node.isValid || !pageNode.isValid) {
            return null;
        }
        this.storePages.set(storeTabIndex, pageNode);
        return pageNode;
    }

    ///
    ///点击事件
    ///

    clickRefreshBtn() {
        if (this.refreshingMarket || this.storeTabsArray[this.selectedTabIndex] !== 0) return;
        const pageNode = this.storePages.get(0);
        if (!pageNode?.isValid || !pageNode.activeInHierarchy) return;
        const page = pageNode.getComponent(marketStorePage);
        if (!page) return;

        let completed = false;
        const complete = async () => {
            if (completed || !this.isValid || !pageNode.isValid) return;
            completed = true;
            this.refreshingMarket = true;
            try {
                await page.refreshItems();
            } catch (error) {
                console.warn('黑市商品刷新失败', error);
            } finally {
                this.refreshingMarket = false;
            }
        };
        try {
            this.refreshingMarket = true;
            videoMgr.watchVideo(25, complete, () => {
                this.refreshingMarket = false;
            });
        } catch (error) {
            this.refreshingMarket = false;
            console.warn('黑市刷新广告失败', error);
        }
    }

    async clickTabBtn(index: number) {
        const storeTabIndex = this.storeTabsArray[index];
        if (storeTabIndex === undefined) {
            return;
        }
        this.selectedTabIndex = index;
        const pageLoadId = ++this.pageLoadId;
        let pageNode = this.storePages.get(storeTabIndex);
        if (!pageNode?.isValid) {
            let pageLoad = this.storePageLoads.get(storeTabIndex);
            if (!pageLoad) {
                pageLoad = this.loadStorePage(storeTabIndex);
                this.storePageLoads.set(storeTabIndex, pageLoad);
            }
            try {
                pageNode = await pageLoad;
            } catch (error) {
                console.warn('商城页签加载失败', error);
                return;
            } finally {
                this.storePageLoads.delete(storeTabIndex);
            }
        }
        if (pageLoadId !== this.pageLoadId || !this.node.isValid || !pageNode?.isValid) {
            return;
        }
        // 目标页的文字和按钮就绪后再切换，加载期间保留当前内容。
        this.storePages.forEach((cachedPage) => {
            cachedPage.active = cachedPage === pageNode;
        });
        if (this.refreshBtn) this.refreshBtn.active = storeTabIndex === 0;
        if (storeTabIndex === 0) videoMgr.SDKAdShow(25);
        this.tabContent.children.forEach((tabNode, tabIndex) => {
            const selectNode = tabNode.getChildByName("select");
            if (selectNode) selectNode.active = tabIndex === index;
        });
        pageNode.getComponent(storePageBase)?.refreshPage();
    }

    /**点击关闭 */
    clickCloseBtn() {
        this.onClose();
    }

    onClose() {
        uiMgr.closePage(UIPath.UIStore);
    }

    onUI_Close() {
        this.pageLoadId++;
        this.preloadVersion++;
        if (this.refreshBtn) this.refreshBtn.active = false;
        this.storePages.forEach((pageNode) => {
            pageNode.active = false;
        });
    }

    protected onDestroy(): void {
        this.pageLoadId++;
        this.preloadVersion++;
        this.storePages.clear();
        this.storePageLoads.clear();
    }
}

