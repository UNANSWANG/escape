import { gm } from "../../manager/gm";
import { userMgr } from "../../manager/userManager";
import { netConfig, urlConfig } from "./netConfig";
import { networkCtrl } from "./networkController";


export class httpManager {
    /**是否为线上 */
    isOnline = true;

    /**获取头像昵称后上报；平台信息先于后端登录返回时，由登录成功后补报。 */
    reportUserInfo() {
        if (!gm.isLogin || !userMgr.nickName || !userMgr.avatarUrl) {
            return;
        }
        return this.post(urlConfig.reportUser, {
            nickname: userMgr.nickName,
            profile: userMgr.avatarUrl,
        }, undefined, (error) => {
            console.warn("头像昵称上报失败", error);
        });
    }

    async post($url: string, $data: any = {}, success?, fail?) {
        //数据拼接
        let data: any = Object.assign({}, userMgr.params, $data);
        let url = netConfig.netBaseUrl + $url;


        let sendData = null;

        if (this.isOnline) {
            //线上发送数据格式
            sendData = {
                "data": JSON.stringify(data),
            };
        } else {
            //兜底结构
            sendData = data;
        }

        if(gm.isDebug){
            console.warn("--------->请求url:", url, "请求参数:\n", data);
        }
        try {
            let res = await networkCtrl.post(url, sendData);
            success?.(res);
        } catch (err) {
            fail?.(err);
        }
    }
}
export let httpMgr = new httpManager();
